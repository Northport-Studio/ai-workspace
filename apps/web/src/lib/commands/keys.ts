/**
 * The pure half of the command registry (F40): `when` contexts, key conflicts, and the matcher that turns key presses
 * into commands, sequences (`G I`: G, then I) included. It wraps `hotkey-match.ts`, which knows how one combination
 * is written and matched; no runes here, so it is unit-tested on its own.
 */
import { formatKeys, isTyping, matches, sequenceOf } from "#lib/hotkey-match.ts";

export { formatKeys, isTyping, matches, sequenceOf };

/** How long the second key of a sequence is waited for. */
export const SEQUENCE_MS = 1000;

/**
 * A `when` clause: context names joined by `&&` and `||`, each maybe negated with `!`, `&&` binding tighter
 * (`project && !typing`, `desktop || palette`). Empty or absent is always true. An unknown name is a context that is
 * not active.
 */
export function evalWhen(when: string | undefined, active: (name: string) => boolean): boolean {
	const text = when?.trim();
	if (!text) return true;
	return text.split("||").some((any) =>
		any.split("&&").every((term) => {
			let name = term.trim();
			let negate = false;
			while (name.startsWith("!")) {
				negate = !negate;
				name = name.slice(1).trim();
			}
			return active(name) !== negate;
		}),
	);
}

/** The context names a `when` clause reads. */
export function whenNames(when: string | undefined): string[] {
	return [...new Set((when ?? "").split(/&&|\|\|/).map((t) => t.trim().replace(/^!+/, "").trim()).filter(Boolean))];
}

/** One combination written one way: modifiers in a fixed order, the key in lower case (`Shift+Mod+p` → `mod+shift+p`). */
export function canonical(keys: string): string {
	const sequence = sequenceOf(keys);
	if (sequence) return `${canonical(sequence[0])} ${canonical(sequence[1])}`;
	const parts = keys.split("+");
	const key = (parts.pop() ?? "").toLowerCase();
	const order = ["mod", "ctrl", "alt", "shift"];
	const mods = parts.map((p) => p.toLowerCase()).sort((a, b) => order.indexOf(a) - order.indexOf(b));
	return [...mods, key].join("+");
}

/** What the conflict check and the matcher need of a command. */
export interface KeyBinding {
	id: string;
	keys: string[];
	when?: string;
}

export interface KeyConflict {
	keys: string;
	when: string;
	ids: string[];
}

/**
 * Bindings that would fight over a key within one `when` context: the same combination twice, or a single key that
 * is also the first key of a sequence (`G` and `G I`: the sequence could never start). Commands whose `when`
 * clauses differ are told apart by them, so they are not conflicts.
 */
export function conflicts(bindings: readonly KeyBinding[]): KeyConflict[] {
	const byKey = new Map<string, Set<string>>();
	const add = (keys: string, when: string, id: string) => {
		const at = `${when}\u0000${keys}`;
		byKey.set(at, (byKey.get(at) ?? new Set()).add(id));
	};
	for (const b of bindings) {
		const when = (b.when ?? "").replace(/\s+/g, "");
		for (const combo of b.keys) add(canonical(combo), when, b.id);
	}
	const out: KeyConflict[] = [];
	for (const [at, ids] of byKey) {
		const [when, keys] = at.split("\u0000") as [string, string];
		if (ids.size > 1) out.push({ keys, when, ids: [...ids] });
		if (keys.includes(" ")) continue;
		// A single key that starts a sequence in the same context.
		const starts = [...byKey].filter(([other]) => other.startsWith(`${when}\u0000${keys} `)).flatMap(([, s]) => [...s]);
		if (starts.length) out.push({ keys, when, ids: [...ids, ...starts] });
	}
	return out;
}

/** What a key press does: run a command, wait for a sequence's second key, or nothing of ours. */
export type KeyOutcome = { kind: "run"; id: string } | { kind: "pending" } | null;

type Press = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "timeStamp">;

const MODIFIER_KEYS = ["Shift", "Control", "Alt", "Meta"];

/**
 * Matches key presses against bindings, newest binding first; holds the first key of a sequence for `SEQUENCE_MS`.
 * The caller says which bindings apply right now (their `when` and whether a handler is there) through `usable`.
 */
export class KeyMatcher {
	#pending: { candidates: { id: string; second: string }[]; until: number } | null = null;

	constructor(
		private readonly timeout = SEQUENCE_MS,
		private readonly mac?: boolean,
	) {}

	/** A sequence's first key was pressed and its second is still awaited. */
	get pending(): boolean {
		return this.#pending !== null;
	}

	reset(): void {
		this.#pending = null;
	}

	press(event: Press, bindings: readonly KeyBinding[], usable: (b: KeyBinding) => boolean = () => true): KeyOutcome {
		if (MODIFIER_KEYS.includes(event.key)) return this.#pending ? { kind: "pending" } : null;
		const m = (combo: string) => matches(combo, event as KeyboardEvent, this.mac);
		if (this.#pending) {
			const { candidates, until } = this.#pending;
			this.#pending = null;
			if (event.timeStamp <= until) {
				const hit = candidates.find((c) => m(c.second));
				if (hit) return { kind: "run", id: hit.id };
			}
			// A late or wrong second key is a key press of its own.
		}
		for (let i = bindings.length - 1; i >= 0; i--) {
			const b = bindings[i]!;
			if (b.keys.some((combo) => !sequenceOf(combo) && m(combo)) && usable(b)) return { kind: "run", id: b.id };
		}
		const candidates: { id: string; second: string }[] = [];
		for (let i = bindings.length - 1; i >= 0; i--) {
			const b = bindings[i]!;
			for (const combo of b.keys) {
				const seq = sequenceOf(combo);
				if (seq && m(seq[0]) && usable(b)) candidates.push({ id: b.id, second: seq[1] });
			}
		}
		if (!candidates.length) return null;
		this.#pending = { candidates, until: event.timeStamp + this.timeout };
		return { kind: "pending" };
	}
}
