/**
 * View-only links to docs (docs/public/features/sharing-and-roles.md → Share a doc outside the organization). A link
 * is a random token: the `doc_share` row keeps its hash for lookups, and the `secret` table a sealed copy (scope
 * `instance`, owner the row's id) so the people who manage it can copy it again. Nothing keeps it in clear text.
 */
import { randomToken, sha256Hex } from "@yard/shared";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { docShare } from "../../db/schema/index.ts";
import type { SecretStore } from "../secretbox.ts";

export type DocShareRow = typeof docShare.$inferSelect;

const SECRET_NAME = "doc-share";
/** 32 random bytes: 256 bits, base64url. */
const TOKEN_BYTES = 32;

export const hashShareToken = (token: string): Promise<string> => sha256Hex(token);
export const shareUrl = (apiUrl: string, token: string): string => `${apiUrl.replace(/\/+$/, "")}/d/${token}`;
/** What a token looks like: anything else is not looked up at all. */
export const SHARE_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export async function liveShare(db: Db, workspaceId: string, docId: string): Promise<DocShareRow | null> {
	const [row] = await db
		.select()
		.from(docShare)
		.where(and(eq(docShare.workspaceId, workspaceId), eq(docShare.docId, docId), isNull(docShare.revokedAt)));
	return row ?? null;
}

/** A new live link for a doc; the caller has checked there is none. Answers the row and its token. */
export async function mintShare(db: Db, secrets: SecretStore, input: { orgId: string; workspaceId: string; sheetId: string | null; docId: string; createdBy: string }): Promise<{ row: DocShareRow; token: string }> {
	const token = randomToken(TOKEN_BYTES);
	const [row] = await db
		.insert(docShare)
		.values({ ...input, tokenHash: await hashShareToken(token) })
		.returning();
	await secrets.put("instance", row!.id, SECRET_NAME, token);
	return { row: row!, token };
}

/** The token of a live link, for "Copy link"; null when its sealed copy cannot be read (another master key). */
export const shareToken = (secrets: SecretStore, row: Pick<DocShareRow, "id">): Promise<string | null> => secrets.get("instance", row.id, SECRET_NAME);

/** Ends links: they answer "not valid" from now on, and their sealed tokens are thrown away. */
export async function revokeShares(db: Db, secrets: SecretStore, rows: Pick<DocShareRow, "id">[]): Promise<void> {
	if (!rows.length) return;
	await db
		.update(docShare)
		.set({ revokedAt: new Date() })
		.where(
			and(
				inArray(
					docShare.id,
					rows.map((r) => r.id),
				),
				isNull(docShare.revokedAt),
			),
		);
	for (const row of rows) await secrets.delete("instance", row.id, SECRET_NAME);
}

/** Every live link of an organization, or of a workspace. */
export async function liveSharesOf(db: Db, where: { orgId: string } | { workspaceId: string }): Promise<DocShareRow[]> {
	const owner = "orgId" in where ? eq(docShare.orgId, where.orgId) : eq(docShare.workspaceId, where.workspaceId);
	return db
		.select()
		.from(docShare)
		.where(and(owner, isNull(docShare.revokedAt)));
}
