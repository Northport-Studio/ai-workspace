/**
 * Drag-to-link (F49): drag a thing of the app (a file, an item, a doc) onto another one's drop zone and the two are
 * linked (`object_link`, `POST /v1/workspaces/{ws}/links`); the toast offers Undo, which deletes the links again
 * (`DELETE /v1/links/{id}`), and Redo makes them again. Mod+L "Link to…" does the same from a picker for the page's
 * object. The zones are `DropTarget`s of kind `link` (`registerDropTarget`); the shell's `DragLayer` drives the drag
 * from the window's drag events and draws the ghost and the zone under the pointer.
 */
import { entityKey, type EntityRef } from "@yard/shared/entity";
import type { AttachItem } from "@yard/shared/ui";
import { entityOfItem } from "@yard/shared/ui/dnd/entity.ts";
import { readDrop, type DragItem } from "@yard/shared/ui/dnd/item.ts";
import { acceptedBy, registerDropTarget, type Refusal } from "@yard/shared/ui/dnd/registry.ts";
import { dropZoneOf, type DropSession, type DropZoneHit } from "@yard/shared/ui/dnd/zones.ts";
import type { UndoEntry } from "#lib/undo/undo.svelte.ts";

/** The drop target kind of every link zone. */
export const LINK_TARGET = "link";

/** One link to make: `thing` linked to `to`, both entity keys (`item:ENG-12`, `file:docs/a.md`). */
export interface LinkBody {
	to: string;
	thing: string;
}

/** The links a drop of `items` on `target` makes: one for each thing that is an entity, once, never to itself. */
export function linkBodies(target: string, items: readonly DragItem[]): LinkBody[] {
	const seen = new Set<string>();
	const out: LinkBody[] = [];
	for (const item of items) {
		const ref = entityOfItem(item);
		if (!ref) continue;
		const thing = entityKey(ref);
		if (thing === target || seen.has(thing)) continue;
		seen.add(thing);
		out.push({ to: target, thing });
	}
	return out;
}

/** Why `target` takes none of `items`, or null when it takes one. */
export function linkRefusal(target: string, items: readonly DragItem[]): string | null {
	if (linkBodies(target, items).length) return null;
	if (items.some((item) => entityOfItem(item) && entityKey(entityOfItem(item) as EntityRef) === target)) return "A thing cannot be linked to itself";
	return "Only things of the workspace can be linked";
}

/** The links API: `httpLinks` in the app, a fake in tests. */
export interface LinkApi {
	create(workspace: string, body: LinkBody): Promise<{ id: string }>;
	remove(id: string): Promise<void>;
}

export interface UndoHost {
	push(entry: UndoEntry, opts?: { toast?: boolean }): void;
}

export interface LinkToasts {
	show(text: string, tone?: "info" | "success" | "warning" | "danger"): void;
}

/** The page's object, for Mod+L: where links go and what the picker offers. */
export interface LinkSubject {
	workspace: string;
	key: string;
	title: string;
	/** What the picker lists. */
	candidates: () => readonly AttachItem[];
}

/** The ghost's point and what it carries. */
export interface DragGhost {
	x: number;
	y: number;
	label: string;
	count: number;
}

export class DragLink {
	/** What is being dragged now; empty when nothing is. */
	items = $state.raw<DragItem[]>([]);
	ghost = $state.raw<DragGhost | null>(null);
	/** The link zone under the pointer, and why it refuses if it does. */
	over = $state.raw<(DropZoneHit & { refusal?: string }) | null>(null);
	/** The Mod+L picker is open. */
	picking = $state(false);
	busy = $state(false);
	error = $state<string | null>(null);
	subject = $state.raw<LinkSubject | null>(null);

	constructor(
		readonly api: LinkApi,
		readonly undo: UndoHost,
		readonly toasts: LinkToasts | null = null,
		/** The workspace the shell is in now, where a dropped link is made; else the subject's. */
		readonly current: (() => string | null) | null = null,
	) {}

	workspace(): string | null {
		return this.current?.() ?? this.subject?.workspace ?? null;
	}

	get armed(): boolean {
		return this.items.length > 0;
	}

	/** For `dropStateOf`: a zone's look. */
	get session(): DropSession {
		return { armed: this.armed, over: this.over ? { kind: this.over.kind, targetId: this.over.targetId, refusal: this.over.refusal } : null };
	}

	/** Makes the links of `bodies` and puts their Undo on the stack. Returns how many were made. */
	async link(workspace: string, bodies: readonly LinkBody[], label: string): Promise<number> {
		if (!bodies.length) return 0;
		this.busy = true;
		this.error = null;
		try {
			let ids = await Promise.all(bodies.map((body) => this.api.create(workspace, body).then((made) => made.id)));
			const what = bodies.length === 1 ? "Linked" : `Linked ${bodies.length} things`;
			this.undo.push(
				{
					label: `${what} to ${label}`,
					undo: async () => {
						await Promise.all(ids.map((id) => this.api.remove(id)));
					},
					redo: async () => {
						ids = await Promise.all(bodies.map((body) => this.api.create(workspace, body).then((made) => made.id)));
					},
				},
				{ toast: true },
			);
			return ids.length;
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
			this.toasts?.show(`Could not link: ${this.error}`, "danger");
			return 0;
		} finally {
			this.busy = false;
		}
	}

	/** Registers the `link` drop target. Returns what takes it away. */
	register(): () => void {
		return registerDropTarget({
			kind: LINK_TARGET,
			accepts: (item, targetId): boolean | Refusal => {
				const refusal = linkRefusal(targetId, [item]);
				return refusal ? { reason: refusal } : true;
			},
			quick: async (items, { targetId }) => {
				const workspace = this.workspace();
				if (!workspace) return;
				await this.link(workspace, linkBodies(targetId, items), this.over?.label || targetId);
			},
		});
	}

	// The window's drag events, in order. The layer calls them.

	start(event: DragEvent): void {
		const items = readDrop(event.dataTransfer).filter((item) => !!entityOfItem(item));
		this.items = items;
		this.over = null;
		this.ghost = items.length ? { x: event.clientX, y: event.clientY, label: items[0]!.label, count: items.length } : null;
	}

	move(event: DragEvent): void {
		if (!this.armed) return;
		if (this.ghost) this.ghost = { ...this.ghost, x: event.clientX, y: event.clientY };
		const zone = dropZoneOf(event.target);
		if (!zone || zone.kind !== LINK_TARGET) {
			this.over = null;
			return;
		}
		const { refusal } = acceptedBy(zone.kind, zone.targetId, this.items);
		this.over = { ...zone, refusal };
		if (refusal) return;
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = "link";
	}

	/** A drop on a link zone that nothing under it took: the links are made. */
	async drop(event: DragEvent): Promise<void> {
		const over = this.over;
		const items = this.items;
		this.end();
		if (event.defaultPrevented || !over || over.refusal || !items.length) return;
		event.preventDefault();
		const workspace = this.workspace();
		if (!workspace) return;
		await this.link(workspace, linkBodies(over.targetId, items), over.label || over.targetId);
	}

	end(): void {
		this.items = [];
		this.ghost = null;
		this.over = null;
	}

	// Mod+L "Link to…".

	/** The page tells which object Mod+L links from, until the returned function is called. */
	setSubject(subject: LinkSubject | null): () => void {
		this.subject = subject;
		return () => {
			if (this.subject === subject) this.subject = null;
		};
	}

	/** Provides `link.to` while there is a subject. Returns what takes it away. */
	provide(host: { provide(id: string, run: () => void): () => void }): () => void {
		return host.provide("link.to", () => {
			if (this.subject) this.pick(true);
			else this.toasts?.show("Open something to link it", "info");
		});
	}

	pick(open: boolean): void {
		this.picking = open;
		this.error = null;
	}

	/** The picker's choice: the subject is linked to it. */
	async linkTo(key: string, title: string): Promise<void> {
		const subject = this.subject;
		if (!subject) return;
		const made = await this.link(subject.workspace, key === subject.key ? [] : [{ to: key, thing: subject.key }], title);
		if (made) this.picking = false;
	}
}
