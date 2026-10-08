/**
 * The services connected for the signed-in person in one organization (their own key, or the organization's), read
 * once when something asks and again on `refresh`. The canvas offers Generate from it.
 */
import { INTEGRATIONS, type IntegrationInfo } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import type { CanvasGenerator } from "#lib/canvas/host.ts";

export class ConnectedServicesState {
	/** Provider ids connected for this person; null until read. */
	ids = $state.raw<string[] | null>(null);
	#orgId: string | null = null;
	#reading = false;

	constructor(private readonly orgId: () => string | null) {}

	/** The connected services that make images or video; reading starts on the first ask. */
	get generators(): CanvasGenerator[] {
		this.#ensure();
		return this.#infos()
			.filter((info) => info.capabilities.some((c) => c.startsWith("generate.")))
			.map((info) => ({ id: info.id, name: info.name, image: info.capabilities.includes("generate.image"), video: info.capabilities.includes("generate.video") }));
	}

	#infos(): IntegrationInfo[] {
		const ids = this.ids ?? [];
		return INTEGRATIONS.filter((info) => ids.includes(info.id));
	}

	#ensure(): void {
		const org = this.orgId();
		if ((this.ids !== null && org === this.#orgId) || this.#reading) return;
		// Asked while a component renders: the read starts after it.
		this.#reading = true;
		queueMicrotask(() => void this.refresh());
	}

	async refresh(): Promise<void> {
		const org = this.orgId();
		this.#reading = true;
		try {
			const [mine, shared] = await Promise.all([
				unwrap(api.GET("/v1/me/integrations")),
				org ? unwrap(api.GET("/v1/orgs/{org}/integrations", { params: { path: { org } } })).catch(() => ({ integrations: [] })) : { integrations: [] },
			]);
			this.#orgId = org;
			this.ids = [...new Set([...mine.integrations, ...shared.integrations].filter((entry) => entry.connected).map((entry) => entry.provider))];
		} catch {
			this.ids = this.ids ?? [];
		} finally {
			this.#reading = false;
		}
	}
}
