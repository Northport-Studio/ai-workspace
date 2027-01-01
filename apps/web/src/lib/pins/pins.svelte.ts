/**
 * The Pinned page (W25): the person's pins in this org, in groups (`pins-model.ts`), kept current from their own
 * channel (`pins.changed`, so a pin made in the sidebar or on another device shows), moved by dragging (saved as the
 * whole order), unpinned, and made by dropping a link or an object's key. The API calls are `pins-api.ts`.
 */
import type { Pin } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { movedOrder, pinGroups, pinOfDrop, type PinGroup, type PinProject } from "./pins-model.ts";

export interface PinsApi {
	list(org: string): Promise<Pin[]>;
	create(org: string, entityKey: string, projectId: string | null): Promise<Pin>;
	remove(id: string): Promise<void>;
	reorder(org: string, ids: string[]): Promise<void>;
	follow(user: string, org: string, onchange: () => void): () => void;
	toast?: (text: string, tone?: "default" | "error") => void;
}

export interface PinsScope {
	/** The org's id (the API's), and its slug (the links'). */
	org: string | null;
	slug: string;
	user: string | null;
	projects: PinProject[];
}

export class PinsPage {
	pins = $state.raw<Pin[]>([]);
	loading = $state(false);
	loaded = $state(false);
	error = $state<string | null>(null);
	#seq = 0;
	readonly api: PinsApi;
	readonly scope: () => PinsScope;
	readonly groups: PinGroup[] = $derived.by(() => pinGroups(this.pins, this.scope().slug, this.scope().projects));

	constructor(api: PinsApi, scope: () => PinsScope) {
		this.api = api;
		this.scope = scope;
	}

	async load(): Promise<void> {
		const org = this.scope().org;
		if (!org) return;
		const seq = ++this.#seq;
		this.loading = true;
		try {
			const pins = await this.api.list(org);
			if (seq !== this.#seq) return;
			this.pins = pins;
			this.error = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) {
				this.loading = false;
				this.loaded = true;
			}
		}
	}

	follow(): () => void {
		const { org, user } = this.scope();
		if (!org || !user) return () => {};
		return this.api.follow(user, org, () => void this.load());
	}

	async unpin(id: string): Promise<void> {
		const before = this.pins;
		this.pins = before.filter((p) => p.id !== id);
		try {
			await this.api.remove(id);
		} catch (err) {
			this.pins = before;
			this.api.toast?.(errorText(err), "error");
		}
	}

	/** The pin `id` before the `to`th row of its group. */
	async move(group: string, id: string, to: number): Promise<void> {
		const org = this.scope().org;
		const rows = this.groups.find((g) => g.id === group)?.rows ?? [];
		if (!org) return;
		const all = this.pins.toSorted((a, b) => a.position - b.position).map((p) => p.id);
		const order = movedOrder(all, rows.map((r) => r.id), id, to);
		if (order.join() === all.join()) return;
		const before = this.pins;
		const at = new Map(order.map((pid, i) => [pid, i]));
		this.pins = before.map((p) => ({ ...p, position: at.get(p.id) ?? p.position }));
		try {
			await this.api.reorder(org, order);
		} catch (err) {
			this.pins = before;
			this.api.toast?.(errorText(err), "error");
		}
	}

	/** A drop on a group: pins what was dropped there (the project's group pins in that project). */
	async drop(group: string, text: string, origin: string | null = null): Promise<boolean> {
		const { org, slug, projects } = this.scope();
		if (!org) return false;
		const target = pinOfDrop(text, slug, origin);
		if (!target) {
			this.api.toast?.("Only a link to something in this org, or its key, can be pinned.", "error");
			return false;
		}
		const projectId = group !== "org" ? group : (projects.find((p) => p.key === target.projectKey)?.id ?? null);
		if (this.pins.some((p) => p.entityKey === target.entityKey && (p.projectId ?? null) === projectId)) {
			this.api.toast?.("That is pinned already.");
			return false;
		}
		try {
			const pin = await this.api.create(org, target.entityKey, projectId);
			this.pins = [...this.pins.filter((p) => p.id !== pin.id), pin];
			this.api.toast?.("Pinned");
			return true;
		} catch (err) {
			this.api.toast?.(errorText(err), "error");
			return false;
		}
	}
}
