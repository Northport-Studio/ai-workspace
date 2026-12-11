/**
 * What happens when a view's button is pressed: the action is checked against what the view's mod may call, asked
 * about first when it writes, run, and its result said in a toast. `open:` opens an entity as a pane and `agent:` asks
 * an agent with the arguments as context; everything else is a registered action (`core.*` or a mod's).
 */
import { actionOwner, mayCall, type ViewAction } from "@yard/shared/view";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { viewRegistry, type ViewRegistry } from "./registry.svelte.ts";

export interface PendingConfirm {
	title: string;
	body: string;
	confirmLabel: string;
	resolve: (ok: boolean) => void;
}

export interface ViewActionsHost {
	workspaceId: string;
	/** The mod whose view this is, and the actions it says it calls (its `needs`). */
	mod: string;
	needs: readonly string[];
	entity: () => unknown;
	project: () => unknown;
	/** `open:<ref>`. */
	open: (ref: unknown) => void;
	/** `agent:<name>`: a new chat with the agent, the arguments as its context. */
	askAgent?: (name: string, args: Record<string, unknown>) => void;
}

/** Turns a camel or dotted action name into words: `jira.issue.move` → "Move issue". */
export const actionWords = (action: string): string => {
	const parts = actionOwner(action).name.split(".");
	const verb = parts.at(-1) ?? action;
	return [verb, ...parts.slice(0, -1).reverse()].join(" ").replace(/^./, (c) => c.toUpperCase());
};

export class ViewActions {
	busy = $state.raw<ReadonlySet<string>>(new Set());
	confirming = $state<PendingConfirm | null>(null);
	/** What the last action answered (shown by a `chat.card` and by tests). */
	last = $state.raw<{ action: string; result: unknown; error: string | null } | null>(null);

	constructor(
		readonly host: ViewActionsHost,
		readonly registry: ViewRegistry = viewRegistry,
	) {}

	async run(action: ViewAction, args: Record<string, unknown>): Promise<unknown> {
		const name = action.action;
		const { kind, name: target } = actionOwner(name);
		if (kind === "open") {
			this.host.open(args.ref ?? args.row ?? args.entity ?? target);
			return null;
		}
		if (kind === "agent") {
			if (!this.host.askAgent) return this.#fail(name, "Agents are not available here.");
			this.host.askAgent(target, args);
			return null;
		}
		if (!mayCall(this.host.mod, this.host.needs, name)) return this.#fail(name, `This view may not call ${name}: the mod does not list it under needs.`);
		const handler = this.registry.action(name);
		if (!handler) return this.#fail(name, `${actionWords(name)} is not available: its mod is not on.`);
		const asked = !!(handler.writes || action.confirm);
		if (asked) {
			const words = typeof action.confirm === "string" ? action.confirm : `${handler.label}${this.host.mod === actionOwner(name).owner ? "" : ` (from ${actionOwner(name).owner})`}?`;
			const ok = await this.#ask({ title: handler.label, body: words, confirmLabel: action.label ?? handler.label });
			if (!ok) return null;
		}
		this.busy = new Set([...this.busy, name]);
		try {
			const confirm = (ask: string) => this.#ask({ title: handler.label, body: ask, confirmLabel: "Go ahead" });
			const result = await handler.run(args, { workspaceId: this.host.workspaceId, caller: this.host.mod, entity: this.host.entity(), project: this.host.project(), approved: asked, confirm });
			this.last = { action: name, result, error: null };
			if (handler.writes) toasts.show(`${handler.label}: done`);
			return result;
		} catch (err) {
			return this.#fail(name, (err as Error).message || `${handler.label} failed.`);
		} finally {
			const next = new Set(this.busy);
			next.delete(name);
			this.busy = next;
		}
	}

	/**
	 * A frame's `yard.call`: answers the action's result. A write runs without a dialog only when the person has just
	 * clicked inside the frame; otherwise it is asked about, and a no answers `{ needs_approval: true }`.
	 */
	async frameCall(name: string, args: Record<string, unknown>, clicked: boolean): Promise<unknown> {
		const { kind } = actionOwner(name);
		if (kind === "open" || kind === "agent") return this.run({ action: name }, args);
		if (!mayCall(this.host.mod, this.host.needs, name)) throw new Error(`This mod may not call ${name}: it does not list it under needs.`);
		const handler = this.registry.action(name);
		if (!handler) throw new Error(`${actionWords(name)} is not available: its mod is not on.`);
		if (handler.writes && !clicked) {
			const ok = await this.#ask({ title: handler.label, body: `${handler.label}${this.host.mod === actionOwner(name).owner ? "" : ` (from ${actionOwner(name).owner})`}?`, confirmLabel: handler.label });
			if (!ok) return { needs_approval: true };
		}
		this.busy = new Set([...this.busy, name]);
		try {
			const confirm = (ask: string) => this.#ask({ title: handler.label, body: ask, confirmLabel: "Go ahead" });
			const result = await handler.run(args, { workspaceId: this.host.workspaceId, caller: this.host.mod, entity: this.host.entity(), project: this.host.project(), approved: handler.writes, confirm });
			this.last = { action: name, result, error: null };
			return result;
		} finally {
			const next = new Set(this.busy);
			next.delete(name);
			this.busy = next;
		}
	}

	/** A data source that is an action reads without asking (it may not write: `writes` handlers are refused). */
	async read(name: string, args: Record<string, unknown>): Promise<unknown> {
		if (!mayCall(this.host.mod, this.host.needs, name)) throw new Error(`This view may not call ${name}.`);
		const handler = this.registry.action(name);
		if (!handler) throw new Error(`${actionWords(name)} is not available.`);
		if (handler.writes) throw new Error(`${name} changes data and cannot be a view's data.`);
		return handler.run(args, { workspaceId: this.host.workspaceId, caller: this.host.mod, entity: this.host.entity(), project: this.host.project() });
	}

	answer(ok: boolean): void {
		const pending = this.confirming;
		this.confirming = null;
		pending?.resolve(ok);
	}

	#ask(input: Omit<PendingConfirm, "resolve">): Promise<boolean> {
		this.confirming?.resolve(false);
		return new Promise((resolve) => (this.confirming = { ...input, resolve }));
	}

	#fail(action: string, error: string): null {
		this.last = { action, result: null, error };
		toasts.show(error, "error");
		return null;
	}
}
