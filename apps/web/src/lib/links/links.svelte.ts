/**
 * The Linked panel's state for one thing (`doc:<id>`, `task:<id>`, …): what it links to, what links to it and what
 * is attached, read from `/links` and kept live by `link.changed` and `comment.thread`.
 */
import { entityKey, entityKindOf, type EntityRef } from "@yard/shared/entity";
import type { EntityLinkDto, LinksDto, SubscriptionDto } from "@yard/shared/contract";
import { carriesItems, entityOfItem, readDrop, type LinkedRow } from "@yard/shared/ui";
import type { IconName } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import { followable, unreadFor } from "#lib/workspace/unread.svelte.ts";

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
	/** Whether the reader follows the thing (Subscribe in the panel); null until read, or for what cannot be followed. */
	subscription = $state<SubscriptionDto | null>(null);
	#off: (() => void) | null = null;
	#unseen: (() => void) | null = null;

	constructor(
		readonly workspaceId: string,
		readonly key: string,
		readonly titles: (key: string) => string | undefined = () => undefined,
	) {}

	/** The page's own titles first (they are live), then the ones the server sent with the links. */
	#titleOf = (other: string): string | undefined => this.titles(other) ?? this.links?.titles?.[other];
	readonly outgoing = $derived(this.links?.outgoing.map((l) => linkedRow(l, this.key, this.#titleOf)) ?? []);
	readonly incoming = $derived(this.links?.incoming.map((l) => linkedRow(l, this.key, this.#titleOf)) ?? []);
	readonly attached = $derived(this.links?.attached.map((l) => linkedRow(l, this.key, this.#titleOf)) ?? []);

	start(): () => void {
		this.#off ??= hub.subscribe(`ws:${this.workspaceId}`, (event) => {
			if (event.name === "comment.thread") return void this.load();
			if (event.name !== "link.changed") return;
			const payload = event.payload as { keys?: string[] };
			if (!payload.keys || payload.keys.includes(this.key)) void this.load();
		});
		void this.load();
		// The thing's view is open: it is read for the reader while it is, and its Subscribe is offered.
		const unread = this.#unread();
		if (unread && !this.#unseen) {
			const stopListening = unread.start();
			const close = unread.open(this.key);
			this.#unseen = () => (close(), stopListening());
			void unread.subscription(this.key).then((sub) => (this.subscription = sub), () => {});
		}
		return () => {
			this.#off?.();
			this.#off = null;
			this.#unseen?.();
			this.#unseen = null;
		};
	}

	#unread() {
		return followable(this.key) && auth.user ? unreadFor(this.workspaceId, auth.user.id) : null;
	}

	/** Why the reader follows it, in the panel's words. */
	get subscribedWhy(): string | undefined {
		const reason = this.subscription?.reason;
		return reason === "owner" ? "You made it" : reason === "contributor" ? "You work on it" : reason === "mentioned" ? "You were mentioned in it" : reason === "subscribed" ? "You subscribed" : undefined;
	}

	/** Subscribe (`on`) or Unsubscribe. */
	async setSubscribed(on: boolean): Promise<void> {
		const unread = this.#unread();
		if (!unread) return;
		try {
			this.subscription = await unread.setSubscribed(this.key, on);
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		}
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

	/** Drag handlers for the panel: anything of the app dropped on it, or pasted while it has focus, is attached. */
	readonly drop = {
		onpaste: (event: ClipboardEvent) => {
			if (!carriesItems(event.clipboardData)) return;
			event.preventDefault();
			for (const item of readDrop(event.clipboardData)) {
				const ref = entityOfItem(item);
				if (ref) void this.attach(ref);
			}
		},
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
