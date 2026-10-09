import { RequestError } from "@yard/shared";
import type { Integration, IntegrationCapability, IntegrationProvider } from "@yard/shared/contract";
import { INTEGRATIONS, integrationInfo } from "@yard/shared/contract";
import type { SecretScope, SecretStore } from "../secretbox.ts";
import type { DriverRegistry, IntegrationDriver } from "./index.ts";

/** What is sealed per integration (scope user or org, name `integration:<provider>`). */
interface Stored {
	apiKey: string;
	connectedAt: string;
}

const nameOf = (provider: IntegrationProvider) => `integration:${provider}`;

export type KeySource = "account" | "org";
export interface ResolvedKey {
	provider: IntegrationProvider;
	key: string;
	source: KeySource;
}

/**
 * Keys a person or an organization connected for outside services. The API
 * calls those services itself through each provider's driver (it never hands
 * a key to a runner or a browser), and only says whether a key is there and
 * how it ends.
 */
export class Integrations {
	constructor(
		private readonly secrets: SecretStore,
		readonly drivers: DriverRegistry,
	) {}

	driver(provider: IntegrationProvider): IntegrationDriver {
		return this.drivers[provider];
	}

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
	async connect(scope: SecretScope, ownerId: string, provider: IntegrationProvider, apiKey: string): Promise<Integration & { warning?: string }> {
		const checked = await this.driver(provider).verify(apiKey);
		await this.secrets.putJson(scope, ownerId, nameOf(provider), { apiKey, connectedAt: new Date().toISOString() } satisfies Stored);
		const described = await this.describe(scope, ownerId, provider);
		return checked?.warning ? { ...described, warning: checked.warning } : described;
	}

	async disconnect(scope: SecretScope, ownerId: string, provider: IntegrationProvider): Promise<void> {
		await this.secrets.delete(scope, ownerId, nameOf(provider));
	}

	async keyOf(scope: SecretScope, ownerId: string, provider: IntegrationProvider): Promise<string | null> {
		return (await this.secrets.getJson<Stored>(scope, ownerId, nameOf(provider)))?.apiKey ?? null;
	}

	/** The person's own key first, then the organization's. */
	async resolve(provider: IntegrationProvider, userId: string, orgId: string | null): Promise<ResolvedKey | null> {
		const own = await this.keyOf("user", userId, provider);
		if (own) return { provider, key: own, source: "account" };
		const shared = orgId ? await this.keyOf("org", orgId, provider) : null;
		return shared ? { provider, key: shared, source: "org" } : null;
	}

	/** The first connected provider that offers `capability`, with its key (the person's own before the organization's). */
	async resolveFor(capability: IntegrationCapability, userId: string, orgId: string | null): Promise<ResolvedKey | null> {
		for (const info of INTEGRATIONS) {
			if (!info.capabilities.includes(capability)) continue;
			const found = await this.resolve(info.id, userId, orgId);
			if (found) return found;
		}
		return null;
	}

	/** Every provider connected for this person (theirs or their organization's), with its key. */
	async connected(userId: string, orgId: string | null): Promise<ResolvedKey[]> {
		const found = await Promise.all(INTEGRATIONS.map((info) => this.resolve(info.id, userId, orgId)));
		return found.filter((entry): entry is ResolvedKey => !!entry);
	}

	/** Speech to text with the provider the key belongs to. The audio is passed through, never kept. */
	async transcribe(found: ResolvedKey, audio: Buffer, mimeType: string): Promise<string> {
		const transcribe = this.driver(found.provider).transcribe;
		if (!transcribe) throw new RequestError(409, "integration_missing", `${integrationInfo(found.provider)?.name ?? found.provider} cannot transcribe.`);
		return transcribe(found.key, audio, mimeType);
	}
}
