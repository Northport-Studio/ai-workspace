import { RequestError } from "@yard/shared";
import type { Integration, IntegrationProvider } from "@yard/shared/contract";
import { INTEGRATIONS } from "@yard/shared/contract";
import type { Env } from "../env.ts";
import type { SecretScope, SecretStore } from "./secretbox.ts";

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
 * Keys a person or an organization connected for outside services. The API
 * calls those services itself (it never hands a key to a runner or a
 * browser), and only says whether a key is there and how it ends.
 */
export class Integrations {
	constructor(
		private readonly env: Env,
		private readonly secrets: SecretStore,
	) {}

	async list(scope: SecretScope, ownerId: string): Promise<Integration[]> {
		return Promise.all(INTEGRATIONS.map((info) => this.describe(scope, ownerId, info.id)));
	}

	async describe(scope: SecretScope, ownerId: string, provider: IntegrationProvider): Promise<Integration> {
		const found = await this.secrets.read(scope, ownerId, nameOf(provider));
		if (found.state !== "ok") return { provider, connected: false, hint: null, connectedAt: null, unreadable: found.state === "unreadable" };
		const stored = JSON.parse(found.value) as Stored;
		return { provider, connected: true, hint: `…${stored.apiKey.slice(-4)}`, connectedAt: stored.connectedAt, unreadable: false };
	}

	/** Checks the key with the service first: a key it refuses is not stored. */
	async connect(scope: SecretScope, ownerId: string, provider: IntegrationProvider, apiKey: string): Promise<Integration> {
		await this.#verify(provider, apiKey);
		await this.secrets.putJson(scope, ownerId, nameOf(provider), { apiKey, connectedAt: new Date().toISOString() } satisfies Stored);
		return this.describe(scope, ownerId, provider);
	}

	async disconnect(scope: SecretScope, ownerId: string, provider: IntegrationProvider): Promise<void> {
		await this.secrets.delete(scope, ownerId, nameOf(provider));
	}

	async keyOf(scope: SecretScope, ownerId: string, provider: IntegrationProvider): Promise<string | null> {
		return (await this.secrets.getJson<Stored>(scope, ownerId, nameOf(provider)))?.apiKey ?? null;
	}

	/** The person's own key first, then the organization's. */
	async resolve(provider: IntegrationProvider, userId: string, orgId: string | null): Promise<{ key: string; source: "account" | "org" } | null> {
		const own = await this.keyOf("user", userId, provider);
		if (own) return { key: own, source: "account" };
		const shared = orgId ? await this.keyOf("org", orgId, provider) : null;
		return shared ? { key: shared, source: "org" } : null;
	}

	/** Speech to text with Mistral. The audio is passed through, never kept. */
	async transcribe(key: string, audio: Buffer, mimeType: string): Promise<string> {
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
