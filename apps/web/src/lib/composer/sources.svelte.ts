/**
 * What every composer of the app offers besides its text (review gap 3: "attach and model everywhere a composer is"):
 *
 * - `ComposerModel`: the agent and account it sends to (Pane's `.p-model`), from the person's agent accounts, the
 *   project's default agent first; the pick is remembered on this browser. Expired accounts are listed, not chosen.
 * - `ObjectSource`: Link object (the paperclip's "Link an object…", Pane's palette) over the org's object search.
 *
 * One `ComposerModel` is shared by the page's composers (`composerModel()`), so a pick in one shows in the others.
 */
import { page } from "$app/state";
import type { AgentAccount, ObjectSearchHit } from "@yard/shared/contract";
import { OBJECT_ICONS, agentName, type AgentAccountChoice } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { httpStartWork } from "#lib/patterns/start-work-api.ts";
import { menuChoices, startChoices, type StartChoice } from "#lib/patterns/start-work.svelte.ts";
import { chipType, objectHref } from "#lib/shell/chip/objects.ts";
import { objectRef } from "#lib/chat-web/object-links.ts";
import type { ComposerState } from "./composer.svelte.ts";
import type { TriggerChar } from "./triggers.ts";
import type { ComposerObject, ComposerSuggestion } from "./types.ts";

const KEY = "yard:composer-model";

interface Store {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

export interface ComposerModelDeps {
	accounts(): Promise<AgentAccount[]>;
	/** The project's default agent (`claude`): its account comes first until something is picked. */
	preferred?: () => string | null;
	storage?: Store | null;
}

/** The `model` prop `Composer` takes. */
export interface ComposerModelProps {
	value: AgentAccountChoice;
	accounts: AgentAccountChoice[];
	showAccount?: boolean;
	onchange: (v: AgentAccountChoice) => void;
}

export class ComposerModel {
	choices = $state.raw<StartChoice[]>([]);
	picked = $state.raw<{ agent: string; account: string } | null>(null);
	loaded = $state(false);
	#loading: Promise<void> | null = null;
	#preferred: (() => string | null) | undefined;

	constructor(readonly deps: ComposerModelDeps) {
		this.#preferred = deps.preferred;
		try {
			const raw = JSON.parse(deps.storage?.getItem(KEY) ?? "null") as { agent?: unknown; account?: unknown } | null;
			if (raw && typeof raw.agent === "string" && typeof raw.account === "string") this.picked = { agent: raw.agent, account: raw.account };
		} catch {
			this.picked = null;
		}
	}

	/** Loads the accounts once; later calls wait for the same load. */
	load(): Promise<void> {
		this.#loading ??= this.deps
			.accounts()
			.then((accounts) => {
				this.choices = startChoices(accounts);
			})
			.catch(() => {
				this.choices = [];
			})
			.finally(() => {
				this.loaded = true;
			});
		return this.#loading;
	}

	/** What it sends to: the pick, else the project's default agent's account, else the first that can run. */
	get choice(): StartChoice | null {
		const usable = this.choices.filter((c) => !c.expired);
		const picked = this.picked && usable.find((c) => c.agent === this.picked!.agent && c.account === this.picked!.account);
		if (picked) return picked;
		const preferred = this.#preferred?.();
		return (preferred && usable.find((c) => c.agent === preferred)) || usable[0] || null;
	}

	/** Which agent comes first until something is picked (the project's default). */
	prefer(preferred: () => string | null): void {
		this.#preferred = preferred;
	}

	pick(choice: AgentAccountChoice): void {
		if (choice.expired) return;
		this.picked = { agent: choice.agent, account: choice.account };
		try {
			this.deps.storage?.setItem(KEY, JSON.stringify(this.picked));
		} catch {
			// A full or blocked storage keeps the pick for this page only.
		}
	}

	/** What a chat that `agent` already answers in goes on with: that agent, on the picked account when it is its. */
	choiceFor(agent: string | null): StartChoice | null {
		const own = this.choice;
		return (agent && own?.agent !== agent && this.choices.find((c) => !c.expired && c.agent === agent)) || own;
	}

	/** The composer's `model` prop: none until an account can run. */
	get props(): ComposerModelProps | null {
		return this.propsOf(this.choice);
	}

	/** The same with `choice` shown, and a pick told to `picked` when it is one chat's own. */
	propsOf(choice: StartChoice | null, picked?: (choice: StartChoice) => void): ComposerModelProps | null {
		if (!choice) return null;
		const accounts = menuChoices(this.choices);
		return {
			value: { agent: choice.agent, account: choice.account, owner: choice.owner },
			accounts,
			showAccount: new Set(accounts.map((a) => a.account)).size > 1,
			onchange: (v) => {
				this.pick(v);
				const to = this.choices.find((c) => !c.expired && c.agent === v.agent && c.account === v.account);
				if (to) picked?.(to);
			},
		};
	}
}

const storage = (): Store | null => {
	try {
		return typeof localStorage === "undefined" ? null : localStorage;
	} catch {
		return null;
	}
};

let shared: ComposerModel | null = null;

/**
 * The page's shared model (the agent accounts are the person's, the same in every org), loaded on first use. `preferred`
 * is the project's default agent; the latest caller's wins.
 */
export function composerModel(preferred?: () => string | null): ComposerModel {
	if (!shared) {
		shared = new ComposerModel({ accounts: httpStartWork.accounts, storage: storage(), preferred });
		if (typeof window !== "undefined") void shared.load();
	} else if (preferred) shared.prefer(preferred);
	return shared;
}

/** A search hit as a Link object row. */
export function hitObject(org: string, hit: ObjectSearchHit): ComposerObject {
	return { type: chipType(hit.kind), ref: objectRef(hit), title: hit.title ?? hit.path ?? hit.refId, ...(hit.key ? { key: hit.key } : {}), href: objectHref(org, hit) };
}

export interface ObjectSourceDeps {
	org: () => string | null;
	/** The project in view: its objects first. */
	project?: () => string | null;
	search?: (org: string, q: string, project: string | null) => Promise<ObjectSearchHit[]>;
	onpick: (obj: ComposerObject) => void;
}

const apiSearch = async (org: string, q: string, project: string | null): Promise<ObjectSearchHit[]> =>
	(await unwrap(api.GET("/v1/orgs/{org}/search", { params: { path: { org }, query: { q, limit: 20, ...(project ? { project } : {}) } } }))).results;

/** The composer's Link object palette: what is typed, what the org's search found. */
export class ObjectSource {
	query = $state("");
	items = $state.raw<ComposerObject[]>([]);
	loading = $state(false);
	#asked = 0;

	constructor(readonly deps: ObjectSourceDeps) {}

	async find(q: string): Promise<void> {
		this.query = q;
		const org = this.deps.org();
		if (!org) return;
		const asked = ++this.#asked;
		this.loading = true;
		try {
			const hits = await (this.deps.search ?? apiSearch)(org, q.trim(), this.deps.project?.() ?? null);
			if (asked === this.#asked) this.items = hits.map((h) => hitObject(org, h));
		} catch {
			if (asked === this.#asked) this.items = [];
		} finally {
			if (asked === this.#asked) this.loading = false;
		}
	}

	/** The composer's `objects` prop; none outside an org (the catalog). */
	get props() {
		if (!this.deps.org()) return null;
		return {
			query: this.query,
			items: this.items,
			loading: this.loading,
			onquery: (q: string) => void this.find(q),
			onpick: (obj: ComposerObject) => {
				this.query = "";
				this.deps.onpick(obj);
			},
		};
	}
}

/** The org in the address (`/[org]/…`): whose objects Link object searches. */
export const orgInView = (): string | null => page.params.org ?? null;

const linkSources = new WeakMap<ComposerState, ObjectSource>();

/** Link object for a composer with a `ComposerState`: a pick becomes one of its link chips. One per state. */
export function composerLinks(state: ComposerState, org: () => string | null = orgInView): ObjectSource {
	let source = linkSources.get(state);
	if (!source) {
		source = new ObjectSource({ org, onpick: (obj) => state.link(obj) });
		linkSources.set(state, source);
	}
	return source;
}

/** Link object for a composer with only text: a pick writes the object's reference (`[[item:SHED-4]](Title)`) at the end. */
export function textLinks(append: (token: string) => void, org: () => string | null = orgInView): ObjectSource {
	return new ObjectSource({ org, onpick: (obj) => append(`[[${obj.ref}]](${obj.title.replace(/[[\]()]/g, "")})`) });
}

/** An object as a `#` suggestion: its key or title as the token, linked when picked. */
export function objectSuggestion(obj: ComposerObject): ComposerSuggestion {
	return {
		id: obj.ref,
		label: obj.title,
		token: `#${obj.key ?? obj.title.replace(/\s+/g, "-")} `,
		icon: OBJECT_ICONS[obj.type],
		meta: obj.key ?? obj.type,
		link: { type: obj.type, ref: obj.ref, title: obj.title, href: obj.href ?? null },
	};
}

/**
 * `@`/`#` suggestions for a composer outside a conversation (Ask): `@` the person's agents (from `composerModel()`),
 * `#` the org's objects from its search.
 */
export function composerSuggest(org: () => string | null = orgInView, search = apiSearch) {
	return async (char: TriggerChar, query: string): Promise<ComposerSuggestion[]> => {
		const q = query.toLowerCase();
		if (char === "@") {
			const agents = [...new Set(composerModel().choices.filter((c) => !c.expired).map((c) => c.agent))];
			return agents.filter((a) => a.includes(q) || agentName(a).toLowerCase().includes(q)).map((a) => ({ id: `a:${a}`, label: agentName(a), token: `@${a} `, icon: "bot" as const, meta: "agent" }));
		}
		const o = org();
		if (char !== "#" || !o) return [];
		return (await search(o, query.trim(), null)).slice(0, 8).map((h) => objectSuggestion(hitObject(o, h)));
	};
}
