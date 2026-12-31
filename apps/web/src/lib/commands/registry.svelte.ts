/**
 * The command registry (F40): every command of the app, by id, with its keys and the context it applies in. The
 * palette's command mode, the `?` sheet and the menu bar are all read from it, so a command is listed exactly where
 * it can be run.
 *
 * - `register(cmd)` adds commands (a command with its own `run` provides itself).
 * - `provide(id, run)` gives a registered command its handler while the provider is on the page (newest wins), so
 *   the table (`defaults.ts`) is written once and the shell's parts fill it in.
 * - `enter(name)` turns a `when` context on while something is on the page (`org`, `project`, `desktop`).
 *   `typing` (a text field has the keyboard) and `terminal` (a terminal has it) are read off each key press.
 * - `run(id)` runs a command; `handle(event)` runs the one a key press names.
 *
 * Keys are handled in the capture phase, before the page's own listeners, but only for commands that have a handler
 * and whose `when` holds: anything else passes through untouched. A `late` command (a canvas's keys) is heard after
 * the page's listeners instead (`handleLate`, the bubble phase): a key a menu, an editor or a dialog took
 * (`defaultPrevented`) is then left alone, save by `whileTyping` ones (Escape), and a handler answering `false` passes
 * the key on to the next late command that matches it.
 */
import { untrack } from "svelte";
import { DEFAULT_COMMANDS, type CommandSpec } from "./defaults.ts";
import { evalWhen, formatKeys, isTyping, KeyMatcher, matches, sequenceOf, type KeyBinding } from "./keys.ts";

export type CommandRun = (args?: unknown) => void | boolean | Promise<void>;

export interface Command extends CommandSpec {
	/** Its own handler; or one is provided later through `provide`. */
	run?: CommandRun;
}

/** One heading of the `?` sheet: `keys` as this machine writes them. */
export interface CommandListing {
	group: string;
	items: { id: string; label: string; keys: string }[];
}

const modalOpen = () => typeof document !== "undefined" && document.querySelector("[aria-modal='true']") !== null;
const inTerminal = (target: EventTarget | null) => typeof Element !== "undefined" && target instanceof Element && !!target.closest(".xterm");

export class CommandRegistry {
	/** Every command, in the order registered. */
	commands = $state.raw<Command[]>([]);
	/** Handlers by command id, newest last. */
	#handlers = $state.raw<Map<string, CommandRun[]>>(new Map());
	/** Contexts that are on, with how many holders each. */
	#contexts = $state.raw<Map<string, number>>(new Map());
	readonly #matcher: KeyMatcher;
	readonly #mac: boolean | undefined;
	#detach: (() => void) | null = null;

	constructor(opts: { timeout?: number; mac?: boolean; defaults?: CommandSpec[] } = {}) {
		this.#matcher = new KeyMatcher(opts.timeout, opts.mac);
		this.#mac = opts.mac;
		if (opts.defaults) this.commands = [...opts.defaults];
	}

	/** Adds commands; the returned function takes them away (and their own handlers). An id registered twice is replaced while the newer is there. */
	register(cmds: Command | Command[]): () => void {
		const list = Array.isArray(cmds) ? cmds : [cmds];
		this.commands = [...untrack(() => this.commands), ...list];
		const provided = list.filter((c) => c.run).map((c) => this.provide(c.id, c.run!));
		return () => {
			this.commands = untrack(() => this.commands).filter((c) => !list.includes(c));
			for (const off of provided) off();
		};
	}

	/** Gives command `id` a handler while the provider is there. The newest handler runs; it may answer `false` to pass to the one before. */
	provide(id: string, run: CommandRun): () => void {
		const next = new Map(untrack(() => this.#handlers));
		next.set(id, [...(next.get(id) ?? []), run]);
		this.#handlers = next;
		return () => {
			const map = new Map(untrack(() => this.#handlers));
			const left = (map.get(id) ?? []).filter((r) => r !== run);
			if (left.length) map.set(id, left);
			else map.delete(id);
			this.#handlers = map;
		};
	}

	/** Turns context `name` on until the returned function is called (counted: two holders keep it on until both let go). */
	enter(name: string): () => void {
		const bump = (by: number) => {
			const map = new Map(untrack(() => this.#contexts));
			const n = (map.get(name) ?? 0) + by;
			if (n > 0) map.set(name, n);
			else map.delete(name);
			this.#contexts = map;
		};
		bump(1);
		let done = false;
		return () => {
			if (done) return;
			done = true;
			bump(-1);
		};
	}

	/** Whether context `name` is on now. */
	active(name: string, event?: Pick<KeyboardEvent, "target">): boolean {
		if (name === "typing") return isTyping(event?.target ?? null) || (typeof document !== "undefined" && isTyping(document.activeElement));
		if (name === "terminal") return inTerminal(event?.target ?? (typeof document !== "undefined" ? document.activeElement : null));
		return (this.#contexts.get(name) ?? 0) > 0;
	}

	/** The command registered under `id` (the newest, when twice). */
	get(id: string): Command | undefined {
		return this.commands.findLast((c) => c.id === id);
	}

	/** Has a handler and its `when` holds: it can be run now, so the palette and the sheet list it. */
	available(id: string, event?: Pick<KeyboardEvent, "target">): boolean {
		const cmd = this.get(id);
		return !!cmd && !!this.#handlers.get(id)?.length && evalWhen(cmd.when, (n) => this.active(n, event));
	}

	/** Runs command `id`. True when a handler took it. */
	run(id: string, args?: unknown): boolean {
		if (!this.available(id)) return false;
		const handlers = this.#handlers.get(id) ?? [];
		for (let i = handlers.length - 1; i >= 0; i--) if (handlers[i]!(args) !== false) return true;
		return false;
	}

	/** Every command that can run now, once per id, in table order (the palette and the menus: not the key-only ones). */
	get runnable(): Command[] {
		return this.#shown().filter((c) => !c.keyOnly);
	}

	/** What can run now and is not hidden, once per id, in table order. */
	#shown(): Command[] {
		const seen = new Set<string>();
		return this.commands.toReversed().filter((c) => !c.hidden && !seen.has(c.id) && (seen.add(c.id), true) && this.available(c.id)).reverse();
	}

	/** The `?` sheet: what can be run now and has a key, by group in the order each group first appears. */
	get listing(): CommandListing[] {
		const groups = new Map<string, CommandListing["items"]>();
		for (const c of this.#shown()) {
			if (!c.keys?.length) continue;
			const list = groups.get(c.group) ?? [];
			list.push({ id: c.id, label: c.title, keys: this.keysOf(c.id) ?? "" });
			groups.set(c.group, list);
		}
		return [...groups].map(([group, items]) => ({ group, items }));
	}

	/** A command's first key as this machine writes it (`⌘K`, `Ctrl K`), for tooltips, menus and palette rows. */
	keysOf(id: string): string | undefined {
		const first = this.get(id)?.keys?.[0];
		return first ? (this.#mac === undefined ? formatKeys(first) : formatKeys(first, this.#mac)) : undefined;
	}

	/** The bindings the capture-phase matcher reads, newest last (the late ones are `handleLate`'s). */
	get bindings(): KeyBinding[] {
		return this.commands.filter((c) => c.keys?.length && !c.late).map((c) => ({ id: c.id, keys: c.keys!, when: c.when }));
	}

	/** Runs the command a key press names. True when one took it (the event is then stopped). */
	handle(event: KeyboardEvent): boolean {
		if (event.isComposing) return false;
		const typing = this.active("typing", event);
		const modal = modalOpen();
		const byId = new Map(this.commands.map((c) => [c.id, c]));
		// In a text field a key sequence ("G S") or a bare letter would eat what is typed, so only chords stay.
		const bindings = typing || modal ? this.bindings.map((b) => ({ ...b, keys: b.keys.filter(typedChord) })).filter((b) => b.keys.length) : this.bindings;
		const outcome = this.#matcher.press(event, bindings, (b) => {
			const cmd = byId.get(b.id);
			// A dialog or a text field keeps its keys, save the palette's own.
			if ((typing || modal) && !cmd?.whileTyping) return false;
			return this.available(b.id, event);
		});
		if (!outcome) return false;
		event.preventDefault();
		event.stopPropagation();
		if (outcome.kind === "run") this.run(outcome.id, event);
		return true;
	}

	/**
	 * Runs the late command a key press names, once the page's own listeners have had it (the bubble phase). Newest
	 * command first, each id once, its handlers newest first; a handler answering `false` passes the key on. Nothing
	 * while a dialog is open; while typing, or when a listener took the key already, only `whileTyping` ones. True
	 * when one took it (its default is then prevented).
	 */
	handleLate(event: KeyboardEvent): boolean {
		if (event.isComposing || modalOpen()) return false;
		const typing = event.defaultPrevented || this.active("typing", event);
		const tried = new Set<string>();
		for (let i = this.commands.length - 1; i >= 0; i--) {
			const cmd = this.commands[i]!;
			if (!cmd.late || tried.has(cmd.id)) continue;
			tried.add(cmd.id);
			if (typing && !cmd.whileTyping) continue;
			if (!cmd.keys?.some((combo) => !sequenceOf(combo) && matches(combo, event, this.#mac))) continue;
			if (!this.available(cmd.id, event)) continue;
			const handlers = this.#handlers.get(cmd.id) ?? [];
			for (let h = handlers.length - 1; h >= 0; h--) {
				if (handlers[h]!(event) === false) continue;
				event.preventDefault();
				return true;
			}
		}
		return false;
	}

	/** Listens for keys on `target` (the window), in the capture phase and (the late commands) the bubble phase; the returned function stops. */
	install(target: Pick<Window, "addEventListener" | "removeEventListener"> = window): () => void {
		this.#detach?.();
		const on = (e: Event) => void this.handle(e as KeyboardEvent);
		const late = (e: Event) => void this.handleLate(e as KeyboardEvent);
		target.addEventListener("keydown", on, true);
		target.addEventListener("keydown", late);
		const off = () => {
			target.removeEventListener("keydown", on, true);
			target.removeEventListener("keydown", late);
			if (this.#detach === off) this.#detach = null;
		};
		this.#detach = off;
		return off;
	}
}

/** The app's registry, with the shell's table (`defaults.ts`) in it. */
export const commands = new CommandRegistry({ defaults: DEFAULT_COMMANDS });

/** True for a key a text field can give away: one chord, not a sequence and not a bare character. */
export function typedChord(keys: string): boolean {
	return !keys.trim().includes(" ") && !/^.$/.test(keys.trim());
}
