/**
 * The Linked panel's state for one thing (`doc:<id>`, `task:<id>`, …): what it links to, what links to it and what
 * is attached, read from `/links` and kept live by `link.changed` and `comment.thread`.
 */
import { entityKey, entityKindOf, type EntityRef } from "@yard/shared/entity";
import type { EntityLinkDto, LinksDto } from "@yard/shared/contract";
import { entityOfItem, readDrop, type LinkedRow } from "@yard/shared/ui";
import type { IconName } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";

import { relationLabel } from "./relation.ts";

const kindOfKey = (key: string): string => key.slice(0, key.indexOf(":"));

/** A row for the other end of `link`, seen from `self`. */
export function linkedRow(link: EntityLinkDto, self: string, titles: (key: string) => string | undefined = () => undefined): LinkedRow {
	const other = link.from.key === self ? link.to.key : link.from.key;
	const kind = entityKindOf(kindOfKey(other));
	const id = other.slice(other.indexOf(":") + 1);
	return {
		id: link.id,
		key: other,
		title: titles(other) ?? (kindOfKey(other) === "file" ? (id.split("/").pop() ?? id) : id),
		label: relationLabel(link.relation, link.from.key === self) ?? kind?.label ?? kindOfKey(other),
		icon: (kind?.icon ?? "dot") as IconName,
		quote: link.quote,
		by: link.createdBy?.name ?? null,
		detachable: link.relation === "attached",
	};
}

export class LinkedState {
	links = $state<LinksDto | null>(null);
	loading = $state(false);
	dropping = $state(false);
	error = $state<string | null>(null);
	/** The attach picker is open. */
	picking = $state(false);
	/** The key being attached from the picker, and why the last one could not be. */
	busyKey = $state<string | null>(null);
	pickError = $state<string | null>(null);
	#off: (() => void) | null = null;

	constructor(
		readonly workspaceId: string,
		readonly key: string,
		readonly titles: (key: string) => string | undefined = () => undefined,
	) {}

	readonly outgoing = $derived(this.links?.outgoing.map((l) => linkedRow(l, this.key, this.titles)) ?? []);
	readonly incoming = $derived(this.links?.incoming.map((l) => linkedRow(l, this.key, this.titles)) ?? []);
	readonly attached = $derived(this.links?.attached.map((l) => linkedRow(l, this.key, this.titles)) ?? []);

	start(): () => void {
		this.#off ??= hub.subscribe(`ws:${this.workspaceId}`, (event) => {
			if (event.name === "comment.thread") return void this.load();
			if (event.name !== "link.changed") return;
			const payload = event.payload as { keys?: string[] };
			if (!payload.keys || payload.keys.includes(this.key)) void this.load();
		});
		void this.load();
		return () => {
			this.#off?.();
			this.#off = null;
		};
	}

	async load(): Promise<void> {
		this.loading = true;
		try {
			this.links = await unwrap(api.GET("/v1/workspaces/{ws}/links", { params: { path: { ws: this.workspaceId }, query: { ref: this.key } } }));
			this.error = null;
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		} finally {
			this.loading = false;
		}
	}

	async attach(thing: EntityRef | string): Promise<void> {
		const key = typeof thing === "string" ? thing : entityKey(thing);
		if (key === this.key) return;
		await unwrap(api.POST("/v1/workspaces/{ws}/links", { params: { path: { ws: this.workspaceId } }, body: { to: this.key, thing: key } }));
		await this.load();
	}

	/** Opens (or closes) the attach picker. */
	pick(open = true): void {
		this.picking = open;
		this.pickError = null;
	}

	/** Attaches what was picked in the picker, which closes once it is. */
	async attachPicked(thing: EntityRef | string): Promise<void> {
		const key = typeof thing === "string" ? thing : entityKey(thing);
		this.busyKey = key;
		this.pickError = null;
		try {
			await this.attach(thing);
			this.picking = false;
		} catch (err) {
			this.pickError = err instanceof Error ? err.message : String(err);
		} finally {
			this.busyKey = null;
		}
	}

	/** The keys attached already, for the picker. */
	readonly attachedKeys = $derived(this.attached.map((row) => row.key));

	async detach(row: LinkedRow): Promise<void> {
		await unwrap(api.DELETE("/v1/links/{id}", { params: { path: { id: row.id } } }));
		await this.load();
	}

	/** Drag handlers for the panel: anything of the app dropped on it is attached. */
	readonly drop = {
		ondragover: (event: DragEvent) => {
			event.preventDefault();
			this.dropping = true;
		},
		ondragleave: () => (this.dropping = false),
		ondrop: (event: DragEvent) => {
			event.preventDefault();
			this.dropping = false;
			for (const item of readDrop(event.dataTransfer)) {
				const ref = entityOfItem(item);
				if (ref) void this.attach(ref);
			}
		},
	};
}
