import { createHmac, timingSafeEqual } from "node:crypto";
import { RequestError } from "@yard/shared";
import { eq, inArray } from "drizzle-orm";
import { feedback, feedbackEntry } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import type { EntryRow } from "./feedback-inbox.ts";

/**
 * Undo for a bulk mark or archive of feedback entries: what a toast's Undo takes back, like `recordTakeBack` does for
 * the canvas. The change answers a signed token that holds what it changed, as it was before; taking it back puts
 * exactly that back (a status with who set it and when, the time an entry was archived), and only on entries still
 * as the change left them: a later change, by anyone, is not undone. Nothing is stored; the token expires.
 */

type Deps = Pick<AppDeps, "db" | "takeBackKey">;

/** Long enough for the toast, with room for a slow click. */
const TTL_MS = 10 * 60_000;

/** One entry the change touched: what it was before, and the stamp the change left on it. */
interface Kept {
	id: string;
	/** Its status before, when the change set another one; `left` is the `statusAt` the change gave it. */
	status?: { was: EntryRow["status"]; byId: string | null; byName: string | null; at: number | null; projectId: string | null; left: number };
	/** When it was archived before (null: it was in the inbox), when the change moved it; `left` is what the change set. */
	archived?: { was: number | null; left: number | null };
}

interface Payload {
	v: 1;
	ws: string;
	user: string;
	exp: number;
	rows: Kept[];
}

export const takeBackKey = (masterKey: Buffer): Buffer => createHmac("sha256", masterKey).update("yard:feedback-take-back:v1").digest();

const ms = (d: Date | null) => (d ? d.getTime() : null);
const sign = (key: Buffer, body: string) => createHmac("sha256", key).update(body).digest("base64url");

/**
 * The token for a change from `before` to `after` (the same entries, read before and after `updateEntries`), for the
 * person who made it in that workspace. Null when the change changed nothing.
 */
export function takeBackToken(deps: Pick<Deps, "takeBackKey">, by: { workspaceId: string; userId: string }, before: EntryRow[], after: EntryRow[]): string | null {
	const now = new Map(after.map((r) => [r.id, r]));
	const rows: Kept[] = [];
	for (const was of before) {
		const is = now.get(was.id);
		if (!is) continue;
		const kept: Kept = { id: was.id };
		if (is.status !== was.status || ms(is.statusAt) !== ms(was.statusAt)) kept.status = { was: was.status, byId: was.statusById, byName: was.statusByName, at: ms(was.statusAt), projectId: was.statusProjectId, left: ms(is.statusAt) ?? 0 };
		if (ms(is.archivedAt) !== ms(was.archivedAt)) kept.archived = { was: ms(was.archivedAt), left: ms(is.archivedAt) };
		if (kept.status || kept.archived) rows.push(kept);
	}
	if (rows.length === 0) return null;
	const payload: Payload = { v: 1, ws: by.workspaceId, user: by.userId, exp: Date.now() + TTL_MS, rows };
	const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
	return `${body}.${sign(deps.takeBackKey, body)}`;
}

const invalid = () => new RequestError(400, "take_back_invalid", "This change cannot be taken back.");

function open(key: Buffer, token: string, by: { workspaceId: string; userId: string }): Payload {
	const [body, mac, extra] = token.split(".");
	if (!body || !mac || extra !== undefined) throw invalid();
	const expected = Buffer.from(sign(key, body));
	const given = Buffer.from(mac);
	if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw invalid();
	let payload: Payload;
	try {
		payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Payload;
	} catch {
		throw invalid();
	}
	// Only the person who made the change takes it back, in the workspace it was made in.
	if (payload.v !== 1 || payload.ws !== by.workspaceId || payload.user !== by.userId) throw invalid();
	if (payload.exp < Date.now()) throw new RequestError(409, "take_back_expired", "Too late to undo this change.");
	return payload;
}

/** Takes back the change the token holds, and the in-app feedback it mirrors. Answers the entries as they are now. */
export async function takeBack(deps: Deps, token: string, by: { workspaceId: string; userId: string }): Promise<EntryRow[]> {
	const { db } = deps;
	const payload = open(deps.takeBackKey, token, by);
	const ids = payload.rows.map((r) => r.id);
	const current = new Map((await db.select().from(feedbackEntry).where(inArray(feedbackEntry.id, ids))).map((r) => [r.id, r]));
	await db.transaction(async (tx) => {
		for (const kept of payload.rows) {
			const row = current.get(kept.id);
			if (!row || row.workspaceId !== payload.ws) continue;
			const set: Partial<EntryRow> = {};
			const s = kept.status;
			if (s && ms(row.statusAt) === s.left) Object.assign(set, { status: s.was, statusById: s.byId, statusByName: s.byName, statusAt: s.at === null ? null : new Date(s.at), statusProjectId: s.projectId });
			const a = kept.archived;
			if (a && ms(row.archivedAt) === a.left) set.archivedAt = a.was === null ? null : new Date(a.was);
			if (Object.keys(set).length === 0) continue;
			await tx.update(feedbackEntry).set(set).where(eq(feedbackEntry.id, row.id));
			if (row.feedbackId) await tx.update(feedback).set({ ...(set.status ? { status: set.status } : {}), ...("archivedAt" in set ? { archivedAt: set.archivedAt } : {}) }).where(eq(feedback.id, row.feedbackId));
		}
	});
	const next = new Map((await db.select().from(feedbackEntry).where(inArray(feedbackEntry.id, ids))).map((r) => [r.id, r]));
	return ids.flatMap((id) => {
		const row = next.get(id);
		return row && row.workspaceId === payload.ws ? [row] : [];
	});
}
