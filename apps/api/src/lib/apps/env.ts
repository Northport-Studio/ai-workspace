/**
 * Env values of apps beside their configs (docs/hosting.md, Env): which secret rows hold a value, and the secrets an
 * app proposal brings along. A secret row's value is sealed under `app-env:<row id>`; a row without one is a secret
 * that still "needs a value".
 */
import type { AppSecretProposal } from "@yard/shared/protocol";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { sealSecret } from "@yard/shared/vault";
import type { AppDeps } from "../../deps.ts";
import { appEnv, sealedSecret, secret } from "../../db/schema/index.ts";
import { putCustomerSecret } from "../vault.ts";
import { type AppEnvRow, applicable, envRows } from "./resolve.ts";

export const envSecretName = (rowId: string) => `app-env:${rowId}`;

/**
 * Which of `names` (org secrets of `orgId`) hold a value, sealed to the org vault (decision 22) or, from before the
 * vault, under the master key. Nothing is opened.
 */
export async function storedOrgSecretNames(db: Db, orgId: string, names: string[]): Promise<Set<string>> {
	if (names.length === 0) return new Set();
	const plain = await db.select({ name: secret.name }).from(secret).where(and(eq(secret.scope, "org"), eq(secret.ownerId, orgId), inArray(secret.name, names)));
	const sealed = await db.select({ name: sealedSecret.name }).from(sealedSecret).where(and(eq(sealedSecret.scope, "org"), eq(sealedSecret.ownerId, orgId), inArray(sealedSecret.name, names)));
	return new Set([...plain, ...sealed].map((f) => f.name));
}

/** The ids of the secret rows that have a stored value. */
export async function storedSecretRows(db: Db, orgId: string, rows: Pick<AppEnvRow, "id" | "secret">[]): Promise<Set<string>> {
	const found = await storedOrgSecretNames(db, orgId, rows.filter((r) => r.secret).map((r) => envSecretName(r.id)));
	return new Set([...found].map((name) => name.slice("app-env:".length)));
}

/** A value for a generated secret: random bytes in the encoding asked for, after its prefix (`k1:<key>`). */
export function generateSecret(spec: NonNullable<AppSecretProposal["generate"]>): string {
	const bytes = Buffer.from(crypto.getRandomValues(new Uint8Array(spec.bytes)));
	return `${spec.prefix ?? ""}${bytes.toString(spec.encoding)}`;
}

/**
 * The secrets of a confirmed app proposal, as env rows of that one app in the layer the app was saved to. A name that
 * already has a row applying to the app (in that layer, or for a project in the workspace's too) is left alone, so
 * proposing again never replaces a key. A generated value is sealed here to the org vault and goes nowhere else (with no
 * vault, under the master key; with `CUSTOMER_SECRETS_SEALED` and no vault it is left without a value); the others
 * are rows without a value. Returns what was made, by name.
 */
export async function saveProposedSecrets(
	deps: Pick<AppDeps, "db" | "secrets" | "sealed" | "vaults" | "env">,
	owner: { orgId: string; workspaceId: string; containerId: string | null },
	app: { repoId: string; name: string },
	proposed: AppSecretProposal[],
	userId: string,
): Promise<{ generated: string[]; empty: string[] }> {
	const { db, vaults, env } = deps;
	const vault = await vaults.forOrg(owner.orgId);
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
		if (entry.generate && (vault || !env.CUSTOMER_SECRETS_SEALED)) {
			const value = generateSecret(entry.generate);
			const input = vault ? { sealed: await sealSecret({ id: vault.id, publicKey: vault.publicKey }, "org", owner.orgId, value) } : { value };
			await putCustomerSecret(deps, "org", owner.orgId, envSecretName(row!.id), owner.orgId, input);
			made.generated.push(entry.name);
		} else made.empty.push(entry.name);
	}
	return made;
}
