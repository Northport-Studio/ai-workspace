import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "./nav.ts";

export type Hoster = components["schemas"]["Hoster"];
export type CreatedHoster = components["schemas"]["CreatedHoster"];

/** An organization's hosters: list, register (the token shown once), rotate, reset device, remove. */
export class HostersState {
	hosters = $state.raw<Hoster[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	busy = $state<string | null>(null);

	constructor(private readonly orgId: () => string | undefined) {}

	async load(): Promise<void> {
		const org = this.orgId();
		if (!org) return;
		try {
			this.hosters = (await unwrap(api.GET("/v1/orgs/{org}/hosters", { params: { path: { org } } }))).hosters;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	async register(name: string): Promise<CreatedHoster | null> {
		const org = this.orgId();
		if (!org) return null;
		return this.#run("register", async () => {
			const created = await unwrap(api.POST("/v1/orgs/{org}/hosters", { params: { path: { org } }, body: { name } }));
			this.hosters = [...this.hosters, created.hoster];
			return created;
		});
	}

	async rotate(id: string): Promise<CreatedHoster | null> {
		const org = this.orgId();
		if (!org) return null;
		return this.#run(`rotate:${id}`, async () => {
			const rotated = await unwrap(api.POST("/v1/orgs/{org}/hosters/{id}/rotate-token", { params: { path: { org, id } } }));
			this.hosters = this.hosters.map((h) => (h.id === id ? rotated.hoster : h));
			return rotated;
		});
	}

	async resetDevice(id: string): Promise<boolean> {
		const org = this.orgId();
		if (!org) return false;
		return !!(await this.#run(`reset:${id}`, async () => {
			const next = await unwrap(api.POST("/v1/orgs/{org}/hosters/{id}/reset-device", { params: { path: { org, id } } }));
			this.hosters = this.hosters.map((h) => (h.id === id ? next : h));
			return true;
		}));
	}

	async remove(id: string): Promise<boolean> {
		const org = this.orgId();
		if (!org) return false;
		return !!(await this.#run(`remove:${id}`, async () => {
			await unwrap(api.DELETE("/v1/orgs/{org}/hosters/{id}", { params: { path: { org, id } } }));
			this.hosters = this.hosters.filter((h) => h.id !== id);
			return true;
		}));
	}

	async #run<T>(action: string, work: () => Promise<T>): Promise<T | null> {
		if (this.busy) return null;
		this.busy = action;
		this.error = null;
		try {
			return await work();
		} catch (err) {
			this.error = errorText(err);
			return null;
		} finally {
			this.busy = null;
		}
	}
}
