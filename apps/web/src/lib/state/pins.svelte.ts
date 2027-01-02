import type { NavPin, Pin } from "@yard/shared/contract";
import type { WorkRef } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { subscribeTopic } from "#lib/realtime/topics.ts";
import { preferences } from "./preferences.svelte.ts";
import { addPin, canPin, movePin, pinKey, refOfPin, refPinKey, removePin, type ResolvedPins } from "./pins.ts";

/**
 * The sidebar's Pinned list of one workspace: the person's own, kept on their account (`preferences.pins`, keyed by
 * workspace) so it follows them to every browser. It is not the canvas blocks' `pinned` flag, which is what the agent
 * reads; pinning here changes nothing the agent is given.
 */
export class PinsState {
	readonly workspace: string;

	/** Pinned, in the order shown. A pin whose target is gone is still listed here; the sidebar leaves it out. */
	get list(): readonly NavPin[] {
		return this.#stored();
	}

	get #keys(): ReadonlySet<string> {
		return new Set(this.list.map(pinKey));
	}

	constructor(workspace: string) {
		this.workspace = workspace;
	}

	/** How the sidebar reads the list against what the workspace has (`SidebarState.resolvedPins`); null until it is there. */
	#resolver: (() => ResolvedPins<unknown>) | null = null;
	/** Corrections already written back: each is written once, whatever answers the account sends later. */
	#healed = new Set<string>();

	/** Called by the sidebar: from then on `live` is the pins it found, not the stored list. Answers with the undo. */
	resolveWith(resolver: () => ResolvedPins<unknown>): () => void {
		this.#resolver = resolver;
		return () => {
			if (this.#resolver === resolver) this.#resolver = null;
		};
	}

	/**
	 * The pins whose target is there, as refs (with the document each is really in): what the composer shows and gives
	 * the agent, and what the sidebar and the overview count. Without the sidebar's reading, every stored pin.
	 */
	get live(): WorkRef[] {
		const resolved = this.#resolver?.();
		return (resolved ? resolved.live.map((entry) => entry.pin) : this.list).map(refOfPin);
	}

	/**
	 * Stores the list with the documents the sidebar found its pins in, once per correction (a pin of a board tab merged
	 * into the workspace's document now names that document). Nothing is written before the account copy is read.
	 */
	heal(corrected: readonly NavPin[] | null): void {
		if (!corrected || !preferences.loaded) return;
		const key = JSON.stringify(corrected.map((pin) => [pinKey(pin), pin.sheetId ?? null]));
		if (this.#healed.has(key)) return;
		this.#healed.add(key);
		this.#set([...corrected]);
	}

	#stored(): readonly NavPin[] {
		return preferences.value.pins?.[this.workspace] ?? [];
	}

	isPinned(ref: Pick<WorkRef, "kind" | "id" | "path" | "ref" | "repoId">): boolean {
		return this.#keys.has(refPinKey(ref));
	}

	canPin = canPin;

	#set(next: NavPin[]): void {
		preferences.update({ pins: { [this.workspace]: next } });
	}

	/**
	 * Where the gap before the `at`th pin shown (the sidebar and the overview list only the live ones) is in the stored
	 * list, which holds the archived, gone and not yet read ones too. Without the sidebar's reading, `at` as it is.
	 */
	#storedAt(at: number): number {
		const live = this.#resolver?.().live.map((entry) => pinKey(entry.pin));
		if (!live) return at;
		const keys = this.list.map(pinKey);
		const before = live[at];
		if (before !== undefined) {
			const found = keys.indexOf(before);
			return found < 0 ? at : found;
		}
		const last = live.length ? keys.indexOf(live[live.length - 1]!) : -1;
		return last < 0 ? keys.length : last + 1;
	}

	/** Pins `ref` before the `at`th pin shown (the end without it); a pin already there is moved. */
	pin(ref: WorkRef, at?: number): void {
		if (this.isPinned(ref)) return at === undefined ? undefined : this.move(ref, at);
		this.#set(addPin(this.list, ref, at === undefined ? undefined : this.#storedAt(at)));
	}

	unpin(ref: Pick<WorkRef, "kind" | "id" | "path" | "ref" | "repoId">): void {
		if (this.isPinned(ref)) this.#set(removePin(this.list, ref));
	}

	toggle(ref: WorkRef): void {
		if (this.isPinned(ref)) this.unpin(ref);
		else this.pin(ref);
	}

	/** Moves `ref` to the gap before the `to`th pin shown. */
	move(ref: Pick<WorkRef, "kind" | "id" | "path" | "ref" | "repoId">, to: number): void {
		this.#set(movePin(this.list, ref, this.#storedAt(to)));
	}
}

/**
 * The person's pins in an org (plan W5, F38): the shell sidebar's Pinned. Kept by the API (`/v1/orgs/{org}/pins`), read
 * again on `pins.changed` (their own channel), so a pin made on another device shows here.
 */
export class OrgPins {
	pins = $state.raw<Pin[]>([]);
	loaded = $state(false);
	readonly #org: () => string | null;

	constructor(org: () => string | null) {
		this.#org = org;
	}

	async load(): Promise<void> {
		const org = this.#org();
		if (!org) return;
		try {
			const { pins } = await unwrap(api.GET("/v1/orgs/{org}/pins", { params: { path: { org } } }));
			if (this.#org() === org) this.pins = [...pins].sort((a, b) => a.position - b.position);
		} catch {
			// Pins are a convenience: without them the sidebar shows none.
		} finally {
			this.loaded = true;
		}
	}

	/** Follows `pins.changed` for the person; returns the stop. */
	watch(userId: string): () => void {
		const org = this.#org();
		return subscribeTopic("user", userId, ["pins.changed"], (event) => {
			if (event.payload.orgId === org) void this.load();
		}, { onReady: () => void this.load() });
	}

	/** Pins a thing by its key (`doc:<id>`), after the others. */
	async pin(entityKey: string, projectId: string | null): Promise<void> {
		const org = this.#org();
		if (!org || this.pins.some((p) => p.entityKey === entityKey)) return;
		const pin = await unwrap(api.POST("/v1/orgs/{org}/pins", { params: { path: { org } }, body: { entityKey: entityKey as never, projectId } }));
		this.pins = [...this.pins.filter((p) => p.id !== pin.id), pin];
	}

	async unpin(id: string): Promise<void> {
		const before = this.pins;
		this.pins = before.filter((p) => p.id !== id);
		try {
			await unwrap(api.DELETE("/v1/pins/{id}", { params: { path: { id } } }));
		} catch {
			this.pins = before;
		}
	}

	/** Puts the pin `id` before the `to`th pin. */
	async move(id: string, to: number): Promise<void> {
		const org = this.#org();
		const from = this.pins.findIndex((p) => p.id === id);
		if (!org || from < 0) return;
		const next = [...this.pins];
		const [pin] = next.splice(from, 1);
		next.splice(to > from ? to - 1 : to, 0, pin!);
		const before = this.pins;
		this.pins = next;
		try {
			await unwrap(api.POST("/v1/pins/reorder", { body: { orgId: org, ids: next.map((p) => p.id) } }));
		} catch {
			this.pins = before;
		}
	}
}
