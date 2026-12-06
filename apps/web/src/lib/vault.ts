/**
 * Sealing secrets in the browser (decision 22). A form that stores a customer secret (an app or monitor secret, a
 * database URL, a bucket key, a webhook, an API key) seals the value here with the org vault's public key, and sends
 * only the envelope: Yard's API stores it and cannot open it. Only the org's runners can.
 */
import { newId } from "@yard/shared";
import { type SealedSecretInput, seal, sealedAad, sealSecret } from "@yard/shared/vault";
import { api, unwrap } from "#lib/api.ts";

interface Known {
	orgId: string;
	vault: { id: string; publicKey: string } | null;
	at: number;
}

/** A vault key is read again after this long, or at once when the API says a secret was sealed for another one. */
const FRESH_MS = 60_000;
const byWorkspace = new Map<string, Known>();
const byOrg = new Map<string, Known>();

/** Shown instead of sending a secret unsealed: the organization has no vault yet. */
export const NO_VAULT = "Connect a computer to store secrets: this organization has no vault yet.";

export class NoVaultError extends Error {
	readonly code = "vault_not_set_up";
	constructor() {
		super(NO_VAULT);
	}
}

async function workspaceVault(workspaceId: string, fresh: boolean): Promise<Known> {
	const cached = byWorkspace.get(workspaceId);
	if (!fresh && cached && Date.now() - cached.at < FRESH_MS) return cached;
	const got = await unwrap(api.GET("/v1/workspaces/{ws}/vault", { params: { path: { ws: workspaceId } } }));
	const known = { orgId: got.orgId, vault: got.vault, at: Date.now() };
	byWorkspace.set(workspaceId, known);
	return known;
}

async function orgVault(org: string, fresh: boolean): Promise<Known> {
	const cached = byOrg.get(org);
	if (!fresh && cached && Date.now() - cached.at < FRESH_MS) return cached;
	const got = await unwrap(api.GET("/v1/orgs/{org}/vault", { params: { path: { org } } }));
	const known = { orgId: got.orgId, vault: got.vault, at: Date.now() };
	byOrg.set(org, known);
	return known;
}

/** Forgets what is known (the API refused an envelope as sealed for another vault: it was rotated). */
export function forgetVaults(): void {
	byWorkspace.clear();
	byOrg.clear();
}

/** Seals an org secret of a workspace's organization. Throws `NoVaultError` when it has no vault yet. */
export async function sealForWorkspace(workspaceId: string, plaintext: string, options: { fresh?: boolean } = {}): Promise<SealedSecretInput> {
	const known = await workspaceVault(workspaceId, options.fresh ?? false);
	if (!known.vault) throw new NoVaultError();
	return sealSecret(known.vault, "org", known.orgId, plaintext);
}

/** Seals an org secret (`org` is its id or slug). Throws `NoVaultError` when it has no vault yet. */
export async function sealForOrg(org: string, plaintext: string, options: { fresh?: boolean } = {}): Promise<SealedSecretInput> {
	const known = await orgVault(org, options.fresh ?? false);
	if (!known.vault) throw new NoVaultError();
	return sealSecret(known.vault, "org", known.orgId, plaintext);
}

/**
 * Runs `send` with a value sealed by `seal`; when the API answers that it was sealed for another vault (rotated since
 * the key was read), seals again with the current key and sends once more.
 */
export async function withSealed<T, S = SealedSecretInput>(seal: (fresh: boolean) => Promise<S>, send: (sealed: S) => Promise<T>): Promise<T> {
	try {
		return await send(await seal(false));
	} catch (err) {
		if ((err as { code?: string }).code !== "vault_mismatch") throw err;
		forgetVaults();
		return send(await seal(true));
	}
}

/**
 * Seals a secret of the person's own (an agent API key) for every vault of their organizations, one copy each: a turn
 * in any of them opens the copy for its own vault. Throws `NoVaultError` when none of their organizations has a vault.
 */
export async function sealForMe(plaintext: string): Promise<{ vaultId: string; id: string; sealed: string }[]> {
	const mine = await unwrap(api.GET("/v1/me/vaults"));
	if (!mine.vaults.length) throw new NoVaultError();
	return Promise.all(
		mine.vaults.map(async (v) => {
			const id = newId("sec");
			return { vaultId: v.id, id, sealed: await seal({ id: v.id, publicKey: v.publicKey }, plaintext, sealedAad("user", mine.userId, id)) };
		}),
	);
}
