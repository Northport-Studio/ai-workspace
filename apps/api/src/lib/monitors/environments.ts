import { RequestError } from "@yard/shared";
import type { MonitorEnvironment } from "@yard/shared/contract";
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { monitorEnvironment, monitorEnvVar } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { type KnownVar, missingForEnvironment, missingSentence, varIsSet } from "./pending.ts";
import { customerSecretForRunner, deleteCustomerSecret, putCustomerSecret, type SealedForRunner, type SecretInput, secretNotSealed } from "../vault.ts";

export type EnvironmentRow = typeof monitorEnvironment.$inferSelect;
type VarRow = typeof monitorEnvVar.$inferSelect;

/** The name a secret variable is sealed under (org scope). */
export const envSecretName = (varId: string) => `monitor-env:${varId}`;

/** Where a draft is made: in a project (`containerId`), or with its block in a document of the workspace (`docId`). */
export interface DraftPlace {
	containerId?: string | null;
	docId?: string | null;
}

/** Which variables each environment of a workspace has and whether each has a value (never the values), and its default environment. */
export interface KnownEnvironments {
	byEnvironment: Map<string, KnownVar[]>;
	defaultId: string | null;
}

export async function knownEnvironments(deps: Pick<AppDeps, "db">, workspaceId: string): Promise<KnownEnvironments> {
	const envs = await deps.db.select({ id: monitorEnvironment.id, isDefault: monitorEnvironment.isDefault }).from(monitorEnvironment).where(eq(monitorEnvironment.workspaceId, workspaceId));
	const vars = envs.length
		? await deps.db.select({ environmentId: monitorEnvVar.environmentId, name: monitorEnvVar.name, secret: monitorEnvVar.secret, empty: monitorEnvVar.empty, value: monitorEnvVar.value }).from(monitorEnvVar).where(inArray(monitorEnvVar.environmentId, envs.map((e) => e.id)))
		: [];
	const byEnvironment = new Map<string, KnownVar[]>(envs.map((e) => [e.id, []]));
	for (const v of vars) byEnvironment.get(v.environmentId)?.push({ name: v.name, set: varIsSet(v) });
	return { byEnvironment, defaultId: envs.find((e) => e.isDefault)?.id ?? null };
}

/** What a draft environment still needs: its variables without a value. Nothing for a live one. */
export const environmentMissing = (row: Pick<EnvironmentRow, "id" | "liveAt">, vars: VarRow[]): string[] => (row.liveAt ? [] : missingForEnvironment(vars.filter((v) => v.environmentId === row.id).map((v) => ({ name: v.name, set: varIsSet(v) }))));

/** An environment as the API shows it: a secret's value is never returned, only that it is set. */
export function environmentDto(row: EnvironmentRow, vars: VarRow[], sources: MonitorEnvironment["sources"] = []): MonitorEnvironment {
	const missing = environmentMissing(row, vars);
	return {
		id: row.id,
		workspaceId: row.workspaceId,
		name: row.name,
		isDefault: row.isDefault,
		vars: vars
			.filter((v) => v.environmentId === row.id)
			.sort((a, b) => a.name.localeCompare(b.name))
			.map((v) => ({ name: v.name, secret: v.secret, value: v.secret ? null : (v.value ?? ""), set: varIsSet(v), updatedAt: v.updatedAt.toISOString() })),
		liveAt: row.liveAt?.toISOString() ?? null,
		containerId: row.containerId,
		docId: row.docId,
		missing,
		ready: missing.length === 0,
		sources,
		changedCount: sources.filter((source) => source.changed).length,
		createdAt: row.createdAt.toISOString(),
		updatedAt: row.updatedAt.toISOString(),
	};
}

export async function listEnvironments(deps: Pick<AppDeps, "db" | "monitors">, workspaceId: string): Promise<MonitorEnvironment[]> {
	const rows = await deps.db.select().from(monitorEnvironment).where(eq(monitorEnvironment.workspaceId, workspaceId)).orderBy(asc(monitorEnvironment.createdAt));
	const vars = rows.length ? await deps.db.select().from(monitorEnvVar).where(inArray(monitorEnvVar.environmentId, rows.map((r) => r.id))) : [];
	const sources = await deps.monitors.sources.forMonitors("environment", rows.map((r) => r.id));
	return rows.map((r) => environmentDto(r, vars, sources.get(r.id) ?? []));
}

export async function getEnvironment(deps: Pick<AppDeps, "db" | "monitors">, id: string): Promise<MonitorEnvironment | null> {
	const [row] = await deps.db.select().from(monitorEnvironment).where(eq(monitorEnvironment.id, id));
	if (!row) return null;
	return environmentDto(row, await deps.db.select().from(monitorEnvVar).where(eq(monitorEnvVar.environmentId, id)), await deps.monitors.sources.list({ kind: "environment", id }));
}

/**
 * Makes an environment. The first live one of a workspace is its default; a draft never is (it would change what
 * the workspace's flows run with before anyone turned it on).
 */
export async function createEnvironment(deps: Pick<AppDeps, "db">, ws: { id: string; orgId: string }, name: string, options: { isDefault?: boolean; draft?: DraftPlace } = {}): Promise<EnvironmentRow> {
	const { db } = deps;
	const [taken] = await db.select({ id: monitorEnvironment.id }).from(monitorEnvironment).where(and(eq(monitorEnvironment.workspaceId, ws.id), eq(monitorEnvironment.name, name)));
	if (taken) throw new RequestError(409, "environment_exists", `There is already an environment named ${name}.`);
	const [first] = options.draft ? [] : await db.select({ id: monitorEnvironment.id }).from(monitorEnvironment).where(and(eq(monitorEnvironment.workspaceId, ws.id), isNotNull(monitorEnvironment.liveAt))).limit(1);
	const isDefault = options.draft ? false : (options.isDefault ?? !first);
	return db.transaction(async (tx) => {
		if (isDefault) await tx.update(monitorEnvironment).set({ isDefault: false }).where(eq(monitorEnvironment.workspaceId, ws.id));
		const [row] = await tx
			.insert(monitorEnvironment)
			.values({ orgId: ws.orgId, workspaceId: ws.id, name, isDefault, liveAt: options.draft ? null : new Date(), containerId: options.draft?.containerId ?? null, docId: options.draft?.docId ?? null })
			.returning();
		return row!;
	});
}

/**
 * Turns a draft environment on, once each of its variables has a value. It becomes the workspace's default when
 * the workspace has none. `place` moves it out of its project. A live one is returned as it is.
 */
export async function turnOnEnvironment(deps: Pick<AppDeps, "db">, row: EnvironmentRow, place?: { docId: string | null }): Promise<EnvironmentRow> {
	if (row.liveAt) return row;
	const vars = await deps.db.select().from(monitorEnvVar).where(eq(monitorEnvVar.environmentId, row.id));
	const missing = environmentMissing(row, vars);
	if (missing.length) throw new RequestError(409, "missing_values", `${missingSentence(missing)} Give ${missing.length === 1 ? "it a value" : "them values"}, then turn it on.`);
	const [hasDefault] = await deps.db.select({ id: monitorEnvironment.id }).from(monitorEnvironment).where(and(eq(monitorEnvironment.workspaceId, row.workspaceId), eq(monitorEnvironment.isDefault, true)));
	const [updated] = await deps.db
		.update(monitorEnvironment)
		.set({ liveAt: new Date(), isDefault: !hasDefault, ...(place ? { containerId: null, docId: place.docId } : {}), updatedAt: new Date() })
		.where(eq(monitorEnvironment.id, row.id))
		.returning();
	return updated!;
}

/**
 * Names a variable without giving it a value (a draft's secret, or a value only a person knows): it counts as
 * missing until someone sets it. One that exists already is left as it is.
 */
export async function declareVariable(deps: Pick<AppDeps, "db">, env: EnvironmentRow, input: { name: string; secret: boolean; userId: string }): Promise<void> {
	await deps.db.insert(monitorEnvVar).values({ environmentId: env.id, name: input.name, value: null, secret: input.secret, empty: true, updatedBy: input.userId }).onConflictDoNothing();
	await deps.db.update(monitorEnvironment).set({ updatedAt: new Date() }).where(eq(monitorEnvironment.id, env.id));
}

/** The environment a flow runs with: its own, else the workspace's default, else none. */
export async function environmentFor(deps: Pick<AppDeps, "db">, workspaceId: string, environmentId: string | null): Promise<EnvironmentRow | null> {
	if (environmentId) {
		const [row] = await deps.db.select().from(monitorEnvironment).where(and(eq(monitorEnvironment.id, environmentId), eq(monitorEnvironment.workspaceId, workspaceId)));
		if (row) return row;
	}
	const [fallback] = await deps.db.select().from(monitorEnvironment).where(and(eq(monitorEnvironment.workspaceId, workspaceId), eq(monitorEnvironment.isDefault, true)));
	return fallback ?? null;
}

/**
 * The values a run gets: plain values as stored, and secrets as envelopes only a runner holding the org vault opens
 * (`sealed`, decision 22). A secret stored before the vault and not migrated yet still goes as its value. They go to
 * the runner in the call's params and nowhere else; `secretNames` tells the box which values to mask in what it sends
 * back.
 */
export async function resolveEnvironment(
	deps: Pick<AppDeps, "db" | "secrets" | "sealed">,
	orgId: string,
	env: EnvironmentRow | null,
): Promise<{ values: Record<string, string>; sealed: Record<string, SealedForRunner>; secretNames: string[] }> {
	if (!env) return { values: {}, sealed: {}, secretNames: [] };
	const vars = await deps.db.select().from(monitorEnvVar).where(eq(monitorEnvVar.environmentId, env.id));
	const values: Record<string, string> = {};
	const sealed: Record<string, SealedForRunner> = {};
	const secretNames: string[] = [];
	for (const v of vars) {
		if (v.empty) continue;
		if (v.secret) {
			const found = await customerSecretForRunner(deps, "org", orgId, envSecretName(v.id));
			if (!found) continue;
			if (found.sealed) sealed[v.name] = found.sealed;
			else values[v.name] = found.plain;
			secretNames.push(v.name);
		} else {
			values[v.name] = v.value ?? "";
		}
	}
	return { values, sealed, secretNames };
}

/**
 * Sets one variable. A secret's value comes sealed (`sealed`); one sent with neither `sealed` nor `value` keeps the
 * stored one. A plain `value` for a secret is from a client older than the vault (refused once
 * `CUSTOMER_SECRETS_SEALED` is on).
 */
export async function putVariable(
	deps: Pick<AppDeps, "db" | "secrets" | "sealed" | "vaults" | "env">,
	env: EnvironmentRow,
	input: { name: string; value: string | null; secret: boolean; sealed?: SecretInput["sealed"]; userId: string },
): Promise<void> {
	const { db } = deps;
	const [old] = await db.select().from(monitorEnvVar).where(and(eq(monitorEnvVar.environmentId, env.id), eq(monitorEnvVar.name, input.name)));
	const given = !!input.sealed || input.value !== null;
	if (input.secret && !given && (!old?.secret || old.empty)) throw new RequestError(400, "invalid_env", `Give ${input.name} a value.`);
	if (!input.secret && input.value === null) throw new RequestError(400, "invalid_env", `Give ${input.name} a value.`);
	if (input.secret && input.value !== null && !input.sealed && deps.env.CUSTOMER_SECRETS_SEALED) throw secretNotSealed();
	// The vault is checked before anything changes: a secret that cannot be stored leaves the variable as it was.
	if (input.secret && input.sealed) await deps.vaults.requireVault(env.orgId);
	const values = { value: input.secret ? null : input.value, secret: input.secret, empty: false, updatedBy: input.userId, updatedAt: new Date() };
	const [row] = old
		? await db.update(monitorEnvVar).set(values).where(eq(monitorEnvVar.id, old.id)).returning()
		: await db.insert(monitorEnvVar).values({ environmentId: env.id, name: input.name, ...values }).returning();
	if (input.secret) await putCustomerSecret(deps, "org", env.orgId, envSecretName(row!.id), env.orgId, { sealed: input.sealed, value: input.value });
	if (!input.secret && old?.secret) await deleteCustomerSecret(deps, "org", env.orgId, envSecretName(old.id));
	await db.update(monitorEnvironment).set({ updatedAt: new Date() }).where(eq(monitorEnvironment.id, env.id));
}

export async function deleteVariable(deps: Pick<AppDeps, "db" | "secrets" | "sealed">, env: EnvironmentRow, name: string): Promise<boolean> {
	const [old] = await deps.db.delete(monitorEnvVar).where(and(eq(monitorEnvVar.environmentId, env.id), eq(monitorEnvVar.name, name))).returning();
	if (!old) return false;
	if (old.secret) await deleteCustomerSecret(deps, "org", env.orgId, envSecretName(old.id));
	return true;
}

/** Removes an environment with its sealed secrets. Flows that used it fall back to the default. */
export async function deleteEnvironment(deps: Pick<AppDeps, "db" | "secrets" | "sealed" | "monitors">, env: EnvironmentRow): Promise<void> {
	const vars = await deps.db.select().from(monitorEnvVar).where(eq(monitorEnvVar.environmentId, env.id));
	for (const v of vars) if (v.secret) await deleteCustomerSecret(deps, "org", env.orgId, envSecretName(v.id));
	await deps.db.delete(monitorEnvironment).where(eq(monitorEnvironment.id, env.id));
	await deps.monitors.sources.removeFor({ kind: "environment", id: env.id });
}
