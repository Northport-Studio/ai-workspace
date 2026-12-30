/**
 * The org home's system (plan O2, `/[org]/all`): `GET /v1/orgs/{org}/home` in one call, and the project cards'
 * order (`PATCH /v1/orgs/{org}/projects/order`), moved by dragging a card.
 */
import type { OrgHome, OrgHomeProject } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";

export class OrgHomeState {
	home = $state.raw<OrgHome | null>(null);
	loading = $state(true);
	error = $state<string | null>(null);
	/** Saving a new order failed: the cards went back. */
	orderError = $state<string | null>(null);

	readonly #org: string;
	#seq = 0;

	constructor(org: string) {
		this.#org = org;
	}

	get projects(): OrgHomeProject[] {
		return this.home?.projects ?? [];
	}

	async load(): Promise<void> {
		const seq = ++this.#seq;
		this.loading = true;
		this.error = null;
		try {
			const home = await unwrap(api.GET("/v1/orgs/{org}/home", { params: { path: { org: this.#org } } }));
			if (seq === this.#seq) this.home = home;
		} catch (e) {
			if (seq === this.#seq) this.error = e instanceof Error ? e.message : "The org home did not load";
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}

	/** Puts card `id` where card `before` is (or last); saves the order, and puts it back when that fails. */
	async move(id: string, before: string | null): Promise<void> {
		const home = this.home;
		if (!home || id === before) return;
		const moving = home.projects.find((p) => p.id === id);
		if (!moving) return;
		const rest = home.projects.filter((p) => p.id !== id);
		const at = before ? rest.findIndex((p) => p.id === before) : rest.length;
		const next = [...rest.slice(0, at < 0 ? rest.length : at), moving, ...rest.slice(at < 0 ? rest.length : at)];
		if (next.every((p, i) => p.id === home.projects[i]?.id)) return;
		this.home = { ...home, projects: next.map((p, i) => ({ ...p, position: i })) };
		this.orderError = null;
		try {
			await unwrap(api.PATCH("/v1/orgs/{org}/projects/order", { params: { path: { org: this.#org } }, body: { order: next.map((p) => p.id) } }));
		} catch (e) {
			this.home = home;
			this.orderError = e instanceof Error ? e.message : "The new order was not saved";
		}
	}
}
