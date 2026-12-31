/**
 * The Ask panel's composer extras (review gap 3): Link an object… and `#` objects become "Looking at" chips for the
 * next question (registered with the session's `askContext` under `ask.linked`), `@` suggests the person's agents.
 * The text stays `ask.draft`; a `ComposerState` only runs the `@`/`#` suggestions. One per session (`askComposer`).
 */
import type { AskChip } from "./ask-context.svelte.ts";
import type { AskContext, AskSession } from "./ask-panel.svelte.ts";
import { appComposer } from "#lib/composer/composer-app.ts";
import { ComposerState } from "#lib/composer/composer.svelte.ts";
import { ObjectSource, composerSuggest, orgInView } from "#lib/composer/sources.svelte.ts";
import type { ComposerSuggestion } from "#lib/composer/types.ts";

export const ASK_LINKED = "ask.linked";

export class AskComposer {
	/** What was linked from the composer: "Looking at" chips until the question goes. */
	linked = $state.raw<AskChip[]>([]);
	readonly box = new ComposerState(appComposer({ workspace: () => null, suggest: composerSuggest() }));
	readonly objects: ObjectSource;

	constructor(readonly ask: AskSession) {
		this.objects = new ObjectSource({ org: orgInView, onpick: (obj) => this.link(obj) });
	}

	link(l: { ref: string; title: string }): void {
		if (this.linked.some((c) => c.ref === l.ref)) return;
		this.#set([...this.linked, { ref: l.ref, label: l.title }]);
	}

	/** A chip's ✕: a linked one goes; one the page registered is dropped for the next question. */
	drop(ref: string): void {
		if (this.linked.some((c) => c.ref === ref)) this.#set(this.linked.filter((c) => c.ref !== ref));
		else this.ask.registry.drop(ref);
	}

	input(value: string, caret: number | null): void {
		this.ask.draft = value;
		this.box.input(value, caret);
	}

	pick(s: ComposerSuggestion): void {
		this.box.pick(s);
		this.ask.draft = this.box.value;
		if (s.link) this.link(s.link);
	}

	async send(context: AskContext | null): Promise<boolean> {
		const ok = await this.ask.send(context);
		if (ok) this.#set([]);
		return ok;
	}

	#set(chips: AskChip[]): void {
		this.linked = chips;
		this.ask.registry.set(ASK_LINKED, chips);
	}
}

const made = new WeakMap<AskSession, AskComposer>();

/** The session's composer extras, made on first use. */
export function askComposer(ask: AskSession): AskComposer {
	let c = made.get(ask);
	if (!c) made.set(ask, (c = new AskComposer(ask)));
	return c;
}
