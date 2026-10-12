/**
 * Env values of apps beside their configs (docs/hosting.md, Env): which secret rows hold a value, and the secrets an
 * app proposal brings along. A secret row's value is sealed under `app-env:<row id>`; a row without one is a secret
 * that still "needs a value".
 */
import type { AppSecretProposal } from "@yard/shared/protocol";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { appEnv, secret } from "../../db/schema/index.ts";
import type { SecretStore } from "../secretbox.ts";
import { type AppEnvRow, applicable, envRows } from "./resolve.ts";

export const envSecretName = (rowId: string) => `app-env:${rowId}`;

/** The ids of the secret rows that have a sealed value. */
export async function storedSecretRows(db: Db, orgId: string, rows: Pick<AppEnvRow, "id" | "secret">[]): Promise<Set<string>> {
	const names = rows.filter((r) => r.secret).map((r) => envSecretName(r.id));
	if (names.length === 0) return new Set();
	const found = await db.select({ name: secret.name }).from(secret).where(and(eq(secret.scope, "org"), eq(secret.ownerId, orgId), inArray(secret.name, names)));
	return new Set(found.map((f) => f.name.slice("app-env:".length)));
}

/** A value for a generated secret: random bytes in the encoding asked for, after its prefix (`k1:<key>`). */
export function generateSecret(spec: NonNullable<AppSecretProposal["generate"]>): string {
	const bytes = Buffer.from(crypto.getRandomValues(new Uint8Array(spec.bytes)));
	return `${spec.prefix ?? ""}${bytes.toString(spec.encoding)}`;
}

/**
 * The secrets of a confirmed app proposal, as env rows of that one app in the layer the app was saved to. A name that
 * already has a row applying to the app (in that layer, or for a project in the workspace's too) is left alone, so
 * proposing again never replaces a key. A generated value is sealed here and goes nowhere else; the others are rows
 * without a value. Returns what was made, by name.
 */
export async function saveProposedSecrets(
	deps: { db: Db; secrets: SecretStore },
	owner: { orgId: string; workspaceId: string; containerId: string | null },
	app: { repoId: string; name: string },
	proposed: AppSecretProposal[],
	userId: string,
): Promise<{ generated: string[]; empty: string[] }> {
	const { db, secrets } = deps;
	const made = { generated: [] as string[], empty: [] as string[] };
	if (proposed.length === 0) return made;
	const rows = [...(await envRows(db, { workspaceId: owner.workspaceId, containerId: null })), ...(owner.containerId ? await envRows(db, { workspaceId: owner.workspaceId, containerId: owner.containerId }) : [])];
	const taken = new Set(applicable(rows, app.repoId, app.name).map((r) => r.name));
	for (const entry of proposed) {
		if (taken.has(entry.name)) continue;
		taken.add(entry.name);
		const [row] = await db
			.insert(appEnv)
			.values({ scope: owner.containerId ? "container" : "workspace", orgId: owner.orgId, workspaceId: owner.workspaceId, containerId: owner.containerId, repoId: app.repoId, appName: app.name, name: entry.name, value: null, secret: true, updatedBy: userId, updatedAt: new Date() })
			.returning();
		if (entry.generate) {
			await secrets.put("org", owner.orgId, envSecretName(row!.id), generateSecret(entry.generate));
			made.generated.push(entry.name);
		} else made.empty.push(entry.name);
	}
	return made;
}
