import { RequestError } from "@yard/shared";
import type { Integration, IntegrationProvider } from "@yard/shared/contract";
import { INTEGRATIONS } from "@yard/shared/contract";
import type { Env } from "../env.ts";
import type { SecretScope, SecretStore } from "./secretbox.ts";
import type { AppDeps } from "../deps.ts";
import { forRunner, type SealedForRunner } from "./vault.ts";

/** A key to call with: in plain (connected before the vault), or sealed, with the runner that opens it. */
type FoundKey = { key: string; sealed?: undefined } | { key?: undefined; sealed: SealedForRunner; runnerId: string };

/** What a connect sends: a key sealed in the browser (decision 22), or in plain from a client older than the vault. */
export interface KeyInput {
	apiKey?: string;
	sealed?: { id: string; sealed: string };
	sealedCopies?: { vaultId: string; id: string; sealed: string }[];
}

/** What is sealed per integration (scope user or org, name `integration:<provider>`). */
interface Stored {
	apiKey: string;
	connectedAt: string;
}

const nameOf = (provider: IntegrationProvider) => `integration:${provider}`;
/** Voxtral: Mistral's speech-to-text model. */
const STT_MODEL = "voxtral-mini-latest";
const EXT: Record<string, string> = { "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/mpeg": "mp3", "audio/wav": "wav" };

/**
 * Keys a person or an organization connected for outside services. A key is sealed in the browser to the vaults of
 * its owner's organizations (decision 22): a runner holding one calls the service, and the API only says whether a key
 * is there. A key connected before the vault is still used here, until the migration moves it.
 */
export class Integrations {
	constructor(
		private readonly env: Env,
		private readonly secrets: SecretStore,
		private readonly deps: () => AppDeps,
	) {}

	async list(scope: SecretScope, ownerId: string): Promise<Integration[]> {
		return Promise.all(INTEGRATIONS.map((info) => this.describe(scope, ownerId, info.id)));
	}

	async describe(scope: SecretScope, ownerId: string, provider: IntegrationProvider): Promise<Integration> {
		const [copy] = scope === "instance" ? [] : await this.deps().sealed.copies(scope, ownerId, nameOf(provider));
		// Sealed, its end is not known here: the API cannot read it.
		if (copy) return { provider, connected: true, hint: null, connectedAt: copy.createdAt.toISOString(), unreadable: false };
		const found = await this.secrets.read(scope, ownerId, nameOf(provider));
		if (found.state !== "ok") return { provider, connected: false, hint: null, connectedAt: null, unreadable: found.state === "unreadable" };
		const stored = JSON.parse(found.value) as Stored;
		return { provider, connected: true, hint: `…${stored.apiKey.slice(-4)}`, connectedAt: stored.connectedAt, unreadable: false };
	}

	/**
	 * Checks the key with the service: a key it refuses is not kept. A sealed key is checked by a runner holding the
	 * vault, after it is stored (the API cannot read it), and removed again when refused.
	 */
	async connect(scope: "user" | "org", ownerId: string, provider: IntegrationProvider, input: KeyInput): Promise<Integration> {
		const deps = this.deps();
		const name = nameOf(provider);
		if (input.sealed || input.sealedCopies) {
			if (scope === "org") {
				if (!input.sealed) throw new RequestError(400, "invalid_request", "An organization's key is sealed to its vault.");
				const vault = await deps.vaults.requireVault(ownerId);
				const runnerId = await deps.vaults.onlineHolder(ownerId);
				const row = await deps.sealed.put("org", ownerId, name, vault.id, input.sealed);
				await this.#verifySealed(provider, { sealed: forRunner(row), runnerId }, () => deps.sealed.delete("org", ownerId, name));
			} else {
				if (!input.sealedCopies) throw new RequestError(400, "invalid_request", "A key of your own is sealed for each of your organizations' vaults.");
				const allowed = new Set((await deps.vaults.userTargets(ownerId)).map((t) => t.vaultId));
				await deps.sealed.putCopies("user", ownerId, name, input.sealedCopies, allowed, null);
				const found = await this.#sealedKey("user", ownerId, provider, null);
				if (!found) {
					await deps.sealed.delete("user", ownerId, name);
					throw new RequestError(409, "vault_unavailable", "Checking the key needs one of your organizations' computers to be online.");
				}
				await this.#verifySealed(provider, found, () => deps.sealed.delete("user", ownerId, name));
			}
			await this.secrets.delete(scope, ownerId, name);
			return this.describe(scope, ownerId, provider);
		}
		if (!input.apiKey) throw new RequestError(400, "invalid_request", "Give the key.");
		if (deps.env.CUSTOMER_SECRETS_SEALED) throw new RequestError(400, "secret_not_sealed", "Keys are sealed before they are sent: reload the page and connect it again.");
		await this.#verify(provider, input.apiKey);
		await this.secrets.putJson(scope, ownerId, name, { apiKey: input.apiKey, connectedAt: new Date().toISOString() } satisfies Stored);
		await deps.sealed.delete(scope, ownerId, name);
		return this.describe(scope, ownerId, provider);
	}

	async disconnect(scope: "user" | "org", ownerId: string, provider: IntegrationProvider): Promise<void> {
		await this.secrets.delete(scope, ownerId, nameOf(provider));
		await this.deps().sealed.delete(scope, ownerId, nameOf(provider));
	}

	/**
	 * A sealed key and a runner that opens it: for an organization's, a holder of its vault; for a person's, a holder of
	 * any vault they have a copy for (`orgId`'s first). Null when there is no sealed key; `vault_unavailable` when no
	 * runner is online for it.
	 */
	async #sealedKey(scope: "user" | "org", ownerId: string, provider: IntegrationProvider, orgId: string | null): Promise<Extract<FoundKey, { sealed: SealedForRunner }> | null> {
		const deps = this.deps();
		const copies = await deps.sealed.copies(scope, ownerId, nameOf(provider));
		if (!copies.length) return null;
		const orgs = await deps.vaults.orgsOf(copies.map((c) => c.vaultId));
		const ordered = [...copies].sort((a, b) => Number(orgs.get(b.vaultId) === orgId) - Number(orgs.get(a.vaultId) === orgId));
		for (const copy of ordered) {
			const vaultOrg = orgs.get(copy.vaultId);
			const runnerId = vaultOrg ? await deps.vaults.onlineHolder(vaultOrg).catch(() => null) : null;
			if (runnerId) return { sealed: forRunner(copy), runnerId };
		}
		throw new RequestError(409, "vault_unavailable", "Mistral is called from one of your organization's computers, and none with vault access is online.");
	}

	async #verifySealed(provider: IntegrationProvider, found: Extract<FoundKey, { sealed: SealedForRunner }>, forget: () => Promise<void>): Promise<void> {
		if (provider !== "mistral") return;
		const res = await this.deps().links.call(found.runnerId, "integration.mistral", { key: found.sealed, op: "verify" }, { timeoutMs: 40_000 }).catch(async (err) => {
			await forget();
			throw err;
		});
		if (res.status === 200) return;
		await forget();
		if (res.status === 401 || res.status === 403) throw new RequestError(400, "integration_key_refused", "Mistral refused that key. Check it and try again.");
		throw new RequestError(502, "integration_failed", `Mistral could not be reached to check the key (${res.error ?? res.status}).`);
	}

	async keyOf(scope: SecretScope, ownerId: string, provider: IntegrationProvider): Promise<string | null> {
		return (await this.secrets.getJson<Stored>(scope, ownerId, nameOf(provider)))?.apiKey ?? null;
	}

	/** Whether a key is there: the person's own first, then the organization's. */
	async available(provider: IntegrationProvider, userId: string, orgId: string | null): Promise<"account" | "org" | null> {
		const { sealed } = this.deps();
		if ((await sealed.has("user", userId, nameOf(provider))) || (await this.keyOf("user", userId, provider))) return "account";
		if (orgId && ((await sealed.has("org", orgId, nameOf(provider))) || (await this.keyOf("org", orgId, provider)))) return "org";
		return null;
	}

	/** The key to call with: the person's own first, then the organization's. */
	async resolve(provider: IntegrationProvider, userId: string, orgId: string | null): Promise<(FoundKey & { source: "account" | "org" }) | null> {
		const ownSealed = await this.#sealedKey("user", userId, provider, orgId);
		if (ownSealed) return { ...ownSealed, source: "account" };
		const own = await this.keyOf("user", userId, provider);
		if (own) return { key: own, source: "account" };
		if (!orgId) return null;
		const orgSealed = await this.#sealedKey("org", orgId, provider, orgId);
		if (orgSealed) return { ...orgSealed, source: "org" };
		const shared = await this.keyOf("org", orgId, provider);
		return shared ? { key: shared, source: "org" } : null;
	}

	/** Speech to text with Mistral, here or (a sealed key) on a runner. The audio is passed through, never kept. */
	async transcribe(found: FoundKey, audio: Buffer, mimeType: string): Promise<string> {
		if (found.sealed) {
			const res = await this.deps().links.call(found.runnerId, "integration.mistral", { key: found.sealed, op: "transcribe", audio: audio.toString("base64"), mimeType }, { timeoutMs: 90_000 });
			if (res.status === 401 || res.status === 403) throw new RequestError(409, "integration_key_refused", "Mistral refused the stored key. Connect it again.");
			if (res.status !== 200 || res.text === undefined) throw new RequestError(502, "integration_failed", `Mistral could not transcribe the recording (${res.error ?? res.status}).`);
			return res.text;
		}
		const key = found.key;
		const type = mimeType.split(";")[0]!.trim() || "audio/webm";
		const form = new FormData();
		form.append("file", new Blob([audio], { type }), `speech.${EXT[type] ?? "webm"}`);
		form.append("model", STT_MODEL);
		const res = await this.#fetch(`${this.env.MISTRAL_API_URL}/v1/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: form });
		if (res.status === 401 || res.status === 403) throw new RequestError(409, "integration_key_refused", "Mistral refused the stored key. Connect it again.");
		if (!res.ok) throw new RequestError(502, "integration_failed", `Mistral could not transcribe the recording (${res.status}).`);
		return (((await res.json()) as { text?: string }).text ?? "").trim();
	}

	async #verify(provider: IntegrationProvider, apiKey: string): Promise<void> {
		if (provider !== "mistral") return;
		const res = await this.#fetch(`${this.env.MISTRAL_API_URL}/v1/models`, { headers: { authorization: `Bearer ${apiKey}` } });
		if (res.status === 401 || res.status === 403) throw new RequestError(400, "integration_key_refused", "Mistral refused that key. Check it and try again.");
		if (!res.ok) throw new RequestError(502, "integration_failed", `Mistral could not be reached to check the key (${res.status}).`);
	}

	async #fetch(url: string, init: RequestInit): Promise<Response> {
		try {
			return await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
		} catch {
			throw new RequestError(502, "integration_failed", "Mistral could not be reached.");
		}
	}
}
