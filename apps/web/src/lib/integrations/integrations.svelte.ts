/**
 * Account → Integrations and Settings → Integrations: which outside services
 * are connected with a key, connecting one (the API checks the key with the
 * service first) and forgetting it. Created per page.
 */
import type { components } from "@yard/shared/client";
import { CAPABILITY_LABELS, INTEGRATION_CATEGORIES, INTEGRATIONS, SUGGESTED_INTEGRATIONS, type IntegrationCategory, type IntegrationInfo, type IntegrationProvider, type SuggestedIntegration } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/state/nav.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

export type Integration = components["schemas"]["Integration"];
/** Whose integrations: the signed-in person's, or an organization's (only its admins change them). */
export type IntegrationOwner = { kind: "user" } | { kind: "org"; orgId: string; canEdit: boolean };

export class IntegrationsState {
	list = $state.raw<Integration[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The provider whose key is being checked or removed. */
	busy = $state<IntegrationProvider | null>(null);
	/** What is typed in each key field. */
	drafts = $state<Partial<Record<IntegrationProvider, string>>>({});
	/** Why the last connect failed, per provider. */
	problems = $state<Partial<Record<IntegrationProvider, string>>>({});
	/** What the service said when it took the key (e.g. an empty balance), per provider. */
	warnings = $state<Partial<Record<IntegrationProvider, string>>>({});

	constructor(private readonly owner: () => IntegrationOwner) {}

	get canEdit(): boolean {
		const owner = this.owner();
		return owner.kind === "user" || owner.canEdit;
	}

	/** Every integration Yard knows, with its state here. */
	get entries(): { info: IntegrationInfo; state: Integration | null }[] {
		return INTEGRATIONS.map((info) => ({ info, state: this.list.find((entry) => entry.provider === info.id) ?? null }));
	}

	/**
	 * The cards by category, in the catalog's order of categories: the services Yard can connect, then the ones
	 * suggested for later ("Coming soon").
	 */
	get groups(): { category: IntegrationCategory; title: string; entries: { info: IntegrationInfo; state: Integration | null }[]; soon: SuggestedIntegration[] }[] {
		const entries = this.entries;
		return (Object.keys(INTEGRATION_CATEGORIES) as IntegrationCategory[])
			.map((category) => ({
				category,
				title: INTEGRATION_CATEGORIES[category],
				entries: entries.filter((entry) => entry.info.category === category),
				soon: SUGGESTED_INTEGRATIONS.filter((item) => item.category === category),
			}))
			.filter((group) => group.entries.length || group.soon.length);
	}

	async load(): Promise<void> {
		const owner = this.owner();
		try {
			const result = owner.kind === "user" ? await unwrap(api.GET("/v1/me/integrations")) : await unwrap(api.GET("/v1/orgs/{org}/integrations", { params: { path: { org: owner.orgId } } }));
			this.list = result.integrations;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	async connect(provider: IntegrationProvider): Promise<boolean> {
		const apiKey = (this.drafts[provider] ?? "").trim();
		if (!apiKey) return false;
		const owner = this.owner();
		this.busy = provider;
		this.problems = { ...this.problems, [provider]: undefined };
		try {
			const body = { apiKey };
			const saved =
				owner.kind === "user"
					? await unwrap(api.PUT("/v1/me/integrations/{provider}", { params: { path: { provider } }, body }))
					: await unwrap(api.PUT("/v1/orgs/{org}/integrations/{provider}", { params: { path: { org: owner.orgId, provider } }, body }));
			this.#replace(saved);
			this.warnings = { ...this.warnings, [provider]: saved.warning };
			this.drafts = { ...this.drafts, [provider]: "" };
			toasts.show(`${nameOf(provider)} connected`);
			return true;
		} catch (err) {
			this.problems = { ...this.problems, [provider]: errorText(err) };
			return false;
		} finally {
			this.busy = null;
		}
	}

	async disconnect(provider: IntegrationProvider): Promise<boolean> {
		const owner = this.owner();
		this.busy = provider;
		try {
			if (owner.kind === "user") await unwrap(api.DELETE("/v1/me/integrations/{provider}", { params: { path: { provider } } }));
			else await unwrap(api.DELETE("/v1/orgs/{org}/integrations/{provider}", { params: { path: { org: owner.orgId, provider } } }));
			this.#replace({ provider, connected: false, hint: null, connectedAt: null, unreadable: false });
			toasts.show(`${nameOf(provider)} disconnected`);
			return true;
		} catch (err) {
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	#replace(entry: Integration): void {
		this.list = [...this.list.filter((item) => item.provider !== entry.provider), entry];
	}
}

/** A service's capabilities in the words its card shows. */
export const capabilityLabels = (info: IntegrationInfo): string[] => info.capabilities.map((capability) => CAPABILITY_LABELS[capability]);

const nameOf = (provider: IntegrationProvider) => INTEGRATIONS.find((info) => info.id === provider)?.name ?? provider;
