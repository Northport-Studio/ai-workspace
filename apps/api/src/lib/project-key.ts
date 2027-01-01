/**
 * Project keys (plan D, DM7): the short capitals items are numbered under (`SHED-41`). A key is derived from the
 * project's name, unique in its org, and editable; a project's old keys stay in `project_key_history` so links and
 * mentions with them still resolve, and no other project of the org may take one of them.
 */
import { RequestError } from "@yard/shared";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { project, projectKeyHistory } from "../db/schema/index.ts";

export const KEY_PATTERN = /^[A-Z][A-Z0-9]{1,5}$/;
const MAX = 6;

/** The key a name suggests: the first letters of its words (2–6), or the start of a one-word name. */
export function deriveKey(name: string): string {
	const words = name
		.normalize("NFKD")
		.replace(/[^\x00-\x7f]/g, "")
		.replace(/([a-z])([A-Z])/g, "$1 $2")
		.toUpperCase()
		.split(/[^A-Z0-9]+/)
		.filter(Boolean)
		// A key starts with a letter: words that are only numbers ("2024 plans") do not lead it.
		.filter((w, _, all) => /^[A-Z]/.test(w) || !all.some((x) => /^[A-Z]/.test(x)));
	let key = words.length >= 2 ? words.map((w) => w[0]).join("") : (words[0] ?? "").slice(0, 4);
	if (key.length < 2 && words[0]) key = (key + words[0].slice(1)).slice(0, Math.max(2, key.length));
	key = key.replace(/^[0-9]+/, "").slice(0, MAX);
	if (!key) return "PRJ";
	return key.length < 2 ? `${key}X` : key;
}

/** `base` when it is free, else `base` with the lowest number from 2 that is (cut so the whole stays within 6). */
export function nextFreeKey(base: string, taken: ReadonlySet<string>): string {
	if (!taken.has(base)) return base;
	for (let n = 2; ; n++) {
		const suffix = String(n);
		const key = base.slice(0, MAX - suffix.length) + suffix;
		if (!taken.has(key)) return key;
	}
}

/** Keys of the org's projects (other than `except`), current and old: none of them may be given out again. */
export async function takenKeys(db: Db, orgId: string, except?: string): Promise<Set<string>> {
	const current = await db
		.select({ key: project.key })
		.from(project)
		.where(and(eq(project.orgId, orgId), except ? ne(project.id, except) : undefined));
	const old = await db
		.select({ key: projectKeyHistory.key })
		.from(projectKeyHistory)
		.where(and(eq(projectKeyHistory.orgId, orgId), except ? ne(projectKeyHistory.projectId, except) : undefined));
	return new Set([...current, ...old].map((r) => r.key).filter((k): k is string => !!k));
}

/** Whether `key` may be this project's: well formed, and no other project of the org has it or had it. */
export async function checkKey(db: Db, orgId: string, projectId: string, key: string): Promise<{ ok: boolean; reason: "invalid" | "taken" | null; suggestion: string }> {
	const wanted = key.trim().toUpperCase();
	const taken = await takenKeys(db, orgId, projectId);
	if (!KEY_PATTERN.test(wanted)) return { ok: false, reason: "invalid", suggestion: nextFreeKey(deriveKey(wanted || "Project"), taken) };
	if (taken.has(wanted)) return { ok: false, reason: "taken", suggestion: nextFreeKey(wanted, taken) };
	return { ok: true, reason: null, suggestion: wanted };
}

/**
 * Gives a project without a key one from its name. Two projects named alike may be keyed at the same moment (the
 * job and a create, or two API instances): the org's unique key wins one of them and the other tries the next key.
 * Returns the key it has, whoever set it.
 */
export async function assignKey(db: Db, projectId: string): Promise<string> {
	for (let attempt = 0; attempt < 20; attempt++) {
		const [row] = await db.select({ orgId: project.orgId, name: project.name, key: project.key }).from(project).where(eq(project.id, projectId));
		if (!row) throw new RequestError(404, "project_not_found");
		if (row.key) return row.key;
		const key = nextFreeKey(deriveKey(row.name), await takenKeys(db, row.orgId, projectId));
		try {
			const [set] = await db
				.update(project)
				.set({ key })
				.where(and(eq(project.id, projectId), isNull(project.key)))
				.returning({ key: project.key });
			if (set?.key) return set.key;
		} catch (err) {
			if (!isUniqueViolation(err)) throw err;
		}
	}
	throw new RequestError(409, "key_taken", "Could not find a free key for this project; set one by hand.");
}

/**
 * Renames a project's key. The old one goes to `project_key_history` (it keeps resolving); taking back one of this
 * project's own old keys removes it from there. A key another project has or had is refused.
 */
export async function renameKey(db: Db, projectId: string, wanted: string): Promise<string> {
	const [row] = await db.select({ orgId: project.orgId, key: project.key }).from(project).where(eq(project.id, projectId));
	if (!row) throw new RequestError(404, "project_not_found");
	const check = await checkKey(db, row.orgId, projectId, wanted);
	if (!check.ok) throw new RequestError(check.reason === "invalid" ? 400 : 409, check.reason === "invalid" ? "invalid_key" : "key_taken", check.reason === "invalid" ? "A key is 2 to 6 capital letters or digits, starting with a letter." : `Another project has or had that key; ${check.suggestion} is free.`);
	const key = check.suggestion;
	if (key === row.key) return key;
	try {
		await db.transaction(async (tx) => {
			if (row.key)
				await tx
					.insert(projectKeyHistory)
					.values({ projectId, orgId: row.orgId, key: row.key, until: new Date() })
					.onConflictDoUpdate({ target: [projectKeyHistory.projectId, projectKeyHistory.key], set: { until: sql`now()` } });
			await tx.delete(projectKeyHistory).where(and(eq(projectKeyHistory.projectId, projectId), eq(projectKeyHistory.key, key)));
			await tx.update(project).set({ key }).where(eq(project.id, projectId));
		});
	} catch (err) {
		if (isUniqueViolation(err)) throw new RequestError(409, "key_taken", "Another project took that key just now.");
		throw err;
	}
	return key;
}

/** The project of an org a key names: its current key, else the newest project that had it. */
export async function projectByKey(db: Db, orgId: string, key: string): Promise<{ id: string; current: boolean } | null> {
	const wanted = key.toUpperCase();
	const [now] = await db.select({ id: project.id }).from(project).where(and(eq(project.orgId, orgId), eq(project.key, wanted)));
	if (now) return { id: now.id, current: true };
	const [old] = await db
		.select({ id: projectKeyHistory.projectId })
		.from(projectKeyHistory)
		.where(and(eq(projectKeyHistory.orgId, orgId), eq(projectKeyHistory.key, wanted)))
		.orderBy(sql`${projectKeyHistory.until} desc`)
		.limit(1);
	return old ? { id: old.id, current: false } : null;
}

/** Postgres' unique_violation, however the driver wraps it. */
export function isUniqueViolation(err: unknown): boolean {
	for (let e: unknown = err; e; e = (e as { cause?: unknown }).cause) {
		if ((e as { code?: string }).code === "23505") return true;
		if (/duplicate key value|unique constraint/i.test(String((e as { message?: string }).message ?? ""))) return true;
	}
	return false;
}
