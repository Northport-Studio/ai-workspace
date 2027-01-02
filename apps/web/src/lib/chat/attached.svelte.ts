/**
 * The cards of what a chat made or is attached to (items and automations), as they are now: an automation's trigger,
 * the secrets it still needs, Turn on and Run once; an item's status. Read when a card first shows and again when
 * the thing changes. One per chat system (`AgentDmSystem`, the item's page); `AttachedCard` draws a view.
 */
import type { AutomationDetail, ChatAttachment, Item, ItemLookup, ItemStatus } from "@yard/shared/contract";
import type { IconName } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { automationsApi, triggerText } from "#lib/automations/automations.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import { stateWords, statusMark } from "#lib/items/format.ts";
import { subscribeTopic } from "#lib/realtime/topics.ts";

type Tone = "neutral" | "success" | "warning" | "danger" | "accent" | "info";

/** How each kind is named and drawn, on its card and its chips. */
export const ATTACHED: Record<ChatAttachment["kind"], { icon: IconName; chip: string; what: string; open: string }> = {
	item: { icon: "circle-dot", chip: "issue", what: "the task", open: "Open the task" },
	automation: { icon: "workflow", chip: "automation", what: "the automation", open: "Open" },
	research: { icon: "book-open", chip: "doc", what: "the research", open: "Read it" },
};

/** Its page under a project's scope. */
export const attachedPath = (a: Pick<ChatAttachment, "kind" | "id" | "key">): string => (a.kind === "item" ? `items/${a.key}` : a.kind === "research" ? `docs/${encodeURIComponent(a.id)}` : `automations/${encodeURIComponent(a.id)}`);

export interface AttachedView {
	kind: ChatAttachment["kind"];
	id: string;
	title: string;
	badge: { label: string; tone: Tone } | null;
	/** What it does or where it stands, in a line. */
	detail: string | null;
	problems: string[];
	needs: string[];
	canTurnOn: boolean;
	canRun: boolean;
	/** Its page. */
	href: string | null;
	busy: boolean;
	gone: boolean;
}

export interface AttachedClient {
	automation(id: string): Promise<AutomationDetail>;
	item(org: string, id: string): Promise<Item | null>;
	setEnabled(id: string, enabled: boolean): Promise<unknown>;
	run(id: string): Promise<unknown>;
	setSecret(project: string, name: string, value: string): Promise<void>;
	follow(project: string, on: () => void): () => void;
}

export const attachedApi: AttachedClient = {
	automation: (id) => automationsApi.detail(id),
	item: async (org, id) => ((await unwrap(api.GET("/v1/orgs/{org}/items/{ref}", { params: { path: { org, ref: id } } }))) as unknown as ItemLookup).item?.item ?? null,
	setEnabled: (id, enabled) => automationsApi.setEnabled(id, enabled),
	run: (id) => automationsApi.run(id, {}, false),
	setSecret: (project, name, value) => automationsApi.setSecret!(project, name, value),
	follow: (project, on) => {
		const offs = [automationsApi.follow!(project, on), subscribeTopic("project", project, ["item.moved", "item.changed", "item.deleted"], on)];
		return () => offs.forEach((off) => off());
	},
};

export interface AttachedDeps {
	/** The project the chat is in, with the org's slug (or id) and the scope its pages are under. */
	place: () => { project: string; org: string; scope: string } | null;
	notify: (text: string, tone?: "default" | "error") => void;
	client?: AttachedClient;
}

export class AttachedThings {
	#automations = $state.raw<Record<string, AutomationDetail | null>>({});
	#items = $state.raw<Record<string, Item | null>>({});
	#busy = $state<string | null>(null);
	readonly #asked = new Map<string, ChatAttachment>();
	readonly #client: AttachedClient;
	#following: string | null = null;
	#off: (() => void) | null = null;
	#again: ReturnType<typeof setTimeout> | undefined;

	constructor(private readonly deps: AttachedDeps) {
		this.#client = deps.client ?? attachedApi;
	}

	/** Reads a card's thing, once; its changes are followed from then on. Called when the card shows. */
	show(a: ChatAttachment): void {
		const place = this.deps.place();
		if (!place || this.#asked.has(a.objectId)) return;
		this.#asked.set(a.objectId, a);
		if (this.#following !== place.project) {
			this.#off?.();
			this.#following = place.project;
			this.#off = this.#client.follow(place.project, () => {
				clearTimeout(this.#again);
				this.#again = setTimeout(() => this.refresh(), 300);
			});
		}
		void this.#read(a);
	}

	refresh(): void {
		for (const a of this.#asked.values()) void this.#read(a);
	}

	async #read(a: ChatAttachment): Promise<void> {
		const org = this.deps.place()?.org;
		if (!org || a.kind === "research") return;
		try {
			if (a.kind === "automation") {
				const found = await this.#client.automation(a.id);
				this.#automations = { ...this.#automations, [a.id]: found };
			} else {
				const found = await this.#client.item(org, a.id);
				this.#items = { ...this.#items, [a.id]: found };
			}
		} catch (err) {
			// Gone says so on the card; anything else leaves what it showed.
			if ((err as { status?: number }).status !== 404) return;
			if (a.kind === "automation") this.#automations = { ...this.#automations, [a.id]: null };
			else this.#items = { ...this.#items, [a.id]: null };
		}
	}

	view(a: ChatAttachment): AttachedView {
		const place = this.deps.place();
		const base = place ? `/${place.org}/${place.scope}` : null;
		const plain = { kind: a.kind, id: a.id, title: a.title, badge: null, detail: null, problems: [], needs: [], canTurnOn: false, canRun: false, busy: this.#busy === a.id, gone: false };
		if (a.kind === "item") {
			const it = this.#items[a.id];
			if (it === null) return { ...plain, detail: "Deleted", href: null, gone: true };
			const status = (it?.status ?? a.state) as ItemStatus | null;
			const mark = status ? statusMark(status) : null;
			return { ...plain, title: it?.title ?? a.title, badge: mark && { label: mark.label, tone: mark.tone as Tone }, detail: [it?.key ?? a.key, it ? stateWords(it) : null].filter(Boolean).join(" · "), href: base && `${base}/items/${it?.key ?? a.key}` };
		}
		if (a.kind === "research") return { ...plain, detail: a.state ? `Filed under ${a.state.split("/").join(" › ")}` : null, href: base && `${base}/${attachedPath(a)}` };
		const auto = this.#automations[a.id];
		if (auto === null) return { ...plain, detail: "Deleted", href: null, gone: true };
		const draft = auto ? auto.draft : a.state === "draft";
		const on = auto ? auto.enabled : a.state === "on";
		const steps = auto?.flow?.steps.length ?? 0;
		const empty = !!auto && draft && !steps;
		const problems = auto?.problems ?? [];
		return {
			...plain,
			title: auto?.title ?? a.title,
			badge: problems.length ? { label: "Has a problem", tone: "danger" } : draft ? { label: "Draft, off", tone: "warning" } : on ? { label: "On", tone: "success" } : { label: "Paused", tone: "neutral" },
			detail: !auto ? null : empty ? "Nothing in it yet" : [triggerText(auto), `${steps} step${steps === 1 ? "" : "s"}`, auto.description].filter(Boolean).join(" · "),
			problems,
			needs: empty ? [] : (auto?.needs ?? []),
			canTurnOn: !!auto && !on && steps > 0 && !problems.length,
			canRun: !!auto && !draft && steps > 0 && !problems.length && !auto.needs.length && !auto.inputs.length,
			href: base && `${base}/automations/${encodeURIComponent(a.id)}`,
		};
	}

	async #act(a: AttachedView, act: () => Promise<unknown>, done: string): Promise<boolean> {
		if (this.#busy) return false;
		this.#busy = a.id;
		try {
			await act();
			this.deps.notify(done);
			return true;
		} catch (err) {
			this.deps.notify(errorText(err), "error");
			return false;
		} finally {
			this.#busy = null;
			this.refresh();
		}
	}

	turnOn(a: AttachedView): Promise<boolean> {
		return this.#act(a, () => this.#client.setEnabled(a.id, true), `${a.title} is on`);
	}

	run(a: AttachedView): Promise<boolean> {
		return this.#act(a, () => this.#client.run(a.id), `Started ${a.title}`);
	}

	saveSecret(a: AttachedView, name: string, value: string): Promise<boolean> {
		const project = this.deps.place()?.project;
		return project ? this.#act(a, () => this.#client.setSecret(project, name, value), `${name} is set`) : Promise.resolve(false);
	}

	dispose(): void {
		clearTimeout(this.#again);
		this.#off?.();
		this.#off = null;
		this.#following = null;
		this.#asked.clear();
	}
}
