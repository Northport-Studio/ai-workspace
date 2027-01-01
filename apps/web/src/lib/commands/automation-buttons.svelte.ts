/**
 * Automation buttons in ⌘K everywhere (A61): the project's automations that ask for a palette button become
 * "Run <label>" commands on every page of the shell, not only on Automations. One that asks for nothing runs
 * straight away; one with inputs opens its form on the Automations page (`?run=<id>`). Made by the org layout.
 */
import type { AutomationSummary } from "@yard/shared/contract";
import { automationsApi, type AutomationsClient, type Notice } from "#lib/automations/automations.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import type { Command } from "./registry.svelte.ts";

/** The query key the Automations page opens a run form for. */
export const RUN_PARAM = "run";

export interface AutomationButtonsDeps {
	/** The project in view (its id), or null on `all` and org pages. */
	project: () => string | null;
	/** Where the project's Automations page is. */
	automationsHref: () => string | null;
	goto: (href: string) => void;
	notify: Notice;
	client?: Pick<AutomationsClient, "list" | "run">;
}

/** The automations with a button in ⌘K, as the page lists them. */
export const paletteButtons = (list: readonly AutomationSummary[]): AutomationSummary[] => list.filter((a) => a.button?.palette && a.indexed && !a.draft);

export const buttonCommandId = (id: string): string => `automation.button.${id}`;

/** The href of the Automations page with `a`'s run form open. */
export const runFormHref = (automations: string, id: string): string => `${automations}${automations.includes("?") ? "&" : "?"}${RUN_PARAM}=${encodeURIComponent(id)}`;

export class AutomationButtons {
	buttons = $state.raw<AutomationSummary[]>([]);
	readonly #deps: AutomationButtonsDeps;
	readonly #client: Pick<AutomationsClient, "list" | "run">;
	#seq = 0;

	constructor(deps: AutomationButtonsDeps) {
		this.#deps = deps;
		this.#client = deps.client ?? automationsApi;
	}

	async load(): Promise<void> {
		const project = this.#deps.project();
		const seq = ++this.#seq;
		if (!project) {
			this.buttons = [];
			return;
		}
		try {
			const { automations } = await this.#client.list(project);
			if (seq === this.#seq) this.buttons = paletteButtons(automations);
		} catch {
			// No buttons while the API is away; the Automations page says why.
			if (seq === this.#seq) this.buttons = [];
		}
	}

	/** One "Run <label>" command per button. */
	get commands(): Command[] {
		return this.buttons.map((a) => ({
			id: buttonCommandId(a.id),
			title: `Run ${a.button!.label}${a.inputs.length ? "…" : ""}`,
			group: "Automations",
			icon: "play",
			keywords: `${a.title} ${a.slug}`,
			run: () => void this.run(a),
		}));
	}

	async run(a: AutomationSummary): Promise<void> {
		if (a.inputs.length) {
			const href = this.#deps.automationsHref();
			if (href) this.#deps.goto(runFormHref(href, a.id));
			return;
		}
		try {
			await this.#client.run(a.id, {}, false);
			this.#deps.notify(`Running ${a.title}`);
		} catch (err) {
			this.#deps.notify(errorText(err), "error");
		}
	}
}
