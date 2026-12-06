/**
 * The tray (plan 7): things picked in Everything, ⌘K or a list, kept while the person goes elsewhere, then added to
 * a chat or made into a project together. It lives for the browser tab (`sessionStorage`), so it survives navigation
 * and a reload but not a new tab.
 */
import type { IconName, WorkRef } from "@yard/shared/ui";

export interface TrayItem {
	kind: string;
	id: string;
	label: string;
	href?: string;
	icon?: IconName;
	/** What a chat takes; null for a kind the composer has no chip for. */
	ref?: WorkRef | null;
}

const KEY = "yard:tray";
const MAX = 50;
const keyOf = (item: Pick<TrayItem, "kind" | "id">) => `${item.kind}:${item.id}`;

function read(): TrayItem[] {
	try {
		const raw = globalThis.sessionStorage?.getItem(KEY);
		const parsed = raw ? (JSON.parse(raw) as unknown) : [];
		return Array.isArray(parsed) ? parsed.filter((item): item is TrayItem => !!item && typeof item === "object" && typeof item.kind === "string" && typeof item.id === "string").slice(0, MAX) : [];
	} catch {
		return [];
	}
}

export class Tray {
	items = $state.raw<TrayItem[]>(read());
	/** Folded to its count, or open. */
	open = $state(false);

	has(item: Pick<TrayItem, "kind" | "id">): boolean {
		return this.items.some((other) => keyOf(other) === keyOf(item));
	}

	/** Adds what is not in it yet, newest last; the oldest go past `MAX`. */
	add(items: TrayItem[]): void {
		const seen = new Set(this.items.map(keyOf));
		const fresh = items.filter((item) => !seen.has(keyOf(item)) && seen.add(keyOf(item)));
		this.#set([...this.items, ...fresh].slice(-MAX));
	}

	remove(item: Pick<TrayItem, "kind" | "id">): void {
		this.#set(this.items.filter((other) => keyOf(other) !== keyOf(item)));
	}

	clear(): void {
		this.#set([]);
		this.open = false;
	}

	/** What a chat can take of it. */
	get refs(): WorkRef[] {
		return this.items.map((item) => item.ref).filter((ref): ref is WorkRef => !!ref);
	}

	#set(items: TrayItem[]): void {
		this.items = items;
		try {
			globalThis.sessionStorage?.setItem(KEY, JSON.stringify(items));
		} catch {
			// Storage refused (a private window): the tray still works until the tab closes.
		}
	}
}

export const tray = new Tray();
