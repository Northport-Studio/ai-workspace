import type { NavPin } from "@yard/shared/contract";
import type { WorkRef } from "@yard/shared/ui";
import { preferences } from "./preferences.svelte.ts";
import { addPin, canPin, movePin, pinKey, refPinKey, removePin } from "./pins.ts";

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

	pin(ref: WorkRef, at?: number): void {
		if (this.isPinned(ref)) return at === undefined ? undefined : this.move(ref, at);
		this.#set(addPin(this.list, ref, at));
	}

	unpin(ref: Pick<WorkRef, "kind" | "id" | "path" | "ref" | "repoId">): void {
		if (this.isPinned(ref)) this.#set(removePin(this.list, ref));
	}

	toggle(ref: WorkRef): void {
		if (this.isPinned(ref)) this.unpin(ref);
		else this.pin(ref);
	}

	move(ref: Pick<WorkRef, "kind" | "id" | "path" | "ref" | "repoId">, to: number): void {
		this.#set(movePin(this.list, ref, to));
	}
}
