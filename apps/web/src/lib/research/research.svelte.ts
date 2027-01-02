/**
 * The research library's systems (wave 17): a project's library (own, shared with it, the org's), the org's research,
 * asking an agent for research and following it, one research doc's detail, and sharing. The Docs layout makes them and
 * shares them by context; the components get what they show as props.
 */
import { getContext, setContext } from "svelte";
import type { OrgResearch, Project, ResearchAsked, ResearchDetail, ResearchShareBody, ShareVersionMode } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { researchApi } from "./research-api.ts";
import type { ResearchRow } from "./research.ts";

export type ResearchIO = Pick<typeof researchApi, "list" | "org" | "get" | "patch" | "share" | "moveToOrg" | "ask" | "refresh">;

/** A project's library: its own research, what is shared with it and the org's, and what is being researched in it. */
export class ResearchLibrary {
	rows = $state.raw<ResearchRow[]>([]);
	asked = $state.raw<ResearchAsked[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	#seq = 0;

	constructor(
		private readonly projectId: () => string | null,
		private readonly io: ResearchIO = researchApi,
	) {}


	async load(): Promise<void> {
		const project = this.projectId();
		if (!project) return;
		const seq = ++this.#seq;
		try {
			const list = await this.io.list(project, { limit: 500 });
			if (seq !== this.#seq) return;
			this.rows = list.research;
			this.asked = list.asked;
			this.error = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loaded = true;
		}
	}

	byDoc(docId: string): ResearchRow | undefined {
		return this.rows.find((r) => r.docId === docId);
	}
}

/** Asking an agent for research: the box's text, what was just asked until the lists know it, and what went wrong. */
export class ResearchAskState {
	topic = $state("");
	/** The project the agent works in, when the page is not of one. */
	project = $state<string | null>(null);
	sending = $state(false);
	error = $state<string | null>(null);
	/** Research ids with a re-check asked for in this visit. */
	refreshing = $state.raw<ReadonlySet<string>>(new Set());
	#sent = $state.raw<ResearchAsked[]>([]);

	constructor(
		private readonly projectId: () => string | null,
		private readonly me: () => { id: string; name: string } | null,
		private readonly io: ResearchIO = researchApi,
	) {}

	/** What is being researched: the list's, and before them what this person just asked that the list does not have yet. */
	shown(listed: readonly ResearchAsked[], project: string | null = null): ResearchAsked[] {
		const known = new Set(listed.map((a) => a.chatId));
		return [...this.#sent.filter((a) => !known.has(a.chatId) && (!project || a.projectId === project)), ...listed];
	}

	/** Starts an agent on the topic. It shows as being researched at once; the box keeps the words if it could not start. */
	async send(): Promise<string | null> {
		const topic = this.topic.trim();
		const projectId = this.projectId();
		if (!topic || !projectId || this.sending) return null;
		const row: ResearchAsked = { chatId: "", projectId, topic: topic.split("\n")[0]!, by: this.me(), status: "working", step: null, askedAt: new Date().toISOString() };
		this.sending = true;
		this.error = null;
		this.topic = "";
		this.#sent = [row, ...this.#sent];
		try {
			const { chatId } = await this.io.ask(projectId, { topic });
			this.#sent = this.#sent.map((a) => (a === row ? { ...row, chatId } : a));
			return chatId;
		} catch (err) {
			this.#sent = this.#sent.filter((a) => a !== row);
			this.topic ||= topic;
			this.error = errorText(err);
			return null;
		} finally {
			this.sending = false;
		}
	}

	/** An agent re-checks one doc and updates it as a new version, working in `projectId`. */
	async refresh(id: string, projectId: string | null): Promise<{ chatId: string } | { error: string }> {
		this.refreshing = new Set([...this.refreshing, id]);
		try {
			return await this.io.refresh(id, projectId ? { projectId } : {});
		} catch (err) {
			this.refreshing = new Set([...this.refreshing].filter((x) => x !== id));
			return { error: errorText(err) };
		}
	}
}

/** What the page reads again for, of a project's events: research filed or revised, and a listed chat that moved on. */
export function researchMoved(event: { name: string; payload?: unknown }, listed: readonly Pick<ResearchAsked, "chatId">[]): boolean {
	if (event.name === "research.changed" || event.name === "chat.created") return true;
	if (!event.name.startsWith("chat.")) return false;
	const chatId = (event.payload as { chatId?: string } | null | undefined)?.chatId;
	return !!chatId && listed.some((a) => a.chatId === chatId);
}

/** The org's research: made at org level, shared by projects, and what the person's projects keep. */
export class OrgResearchState {
	data = $state.raw<OrgResearch | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	#seq = 0;

	constructor(
		private readonly orgId: () => string | null | undefined,
		private readonly io: ResearchIO = researchApi,
	) {}

	async load(): Promise<void> {
		const org = this.orgId();
		if (!org) return;
		const seq = ++this.#seq;
		try {
			const data = await this.io.org(org);
			if (seq !== this.#seq) return;
			this.data = data;
			this.error = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loaded = true;
		}
	}
}

/** One research doc's detail (sources, shares, uses, examples, related), for the reader and the Research tab. */
export class ResearchDocState {
	detail = $state.raw<ResearchDetail | null>(null);
	loading = $state(false);
	error = $state<string | null>(null);
	#seq = 0;

	constructor(private readonly io: ResearchIO = researchApi) {}

	async load(id: string | null): Promise<void> {
		const seq = ++this.#seq;
		if (!id) {
			this.detail = null;
			return;
		}
		if (this.detail?.id !== id) this.detail = null;
		this.loading = true;
		try {
			const d = await this.io.get(id);
			if (seq !== this.#seq) return;
			this.detail = d;
			this.error = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}

	/** Mark it checked now (keeps it fresh without a new version). */
	async checked(): Promise<void> {
		if (!this.detail) return;
		this.detail = await this.io.patch(this.detail.id, { checked: true });
	}
}

export type ShareScope = "project" | "projects" | "org";

export interface ShareChoice {
	projectId: string;
	versionMode: ShareVersionMode;
	canEdit: boolean;
}

/** The Share research dialog: who can use it, which projects at which version, and whether agents may cite it. */
export class ShareFlow {
	open = $state(false);
	target = $state.raw<ResearchDetail | null>(null);
	scope = $state<ShareScope>("project");
	chosen = $state.raw<ShareChoice[]>([]);
	agentsCanCite = $state(true);
	saving = $state(false);
	error = $state<string | null>(null);

	constructor(private readonly io: ResearchIO = researchApi) {}

	show(detail: ResearchDetail): void {
		this.target = detail;
		this.scope = detail.scope;
		this.chosen = detail.shares.map((s) => ({ projectId: s.project.id, versionMode: s.versionMode, canEdit: s.canEdit }));
		this.agentsCanCite = detail.agentsCanCite;
		this.error = null;
		this.open = true;
	}

	close(): void {
		this.open = false;
	}

	toggle(projectId: string, on: boolean): void {
		this.chosen = on ? [...this.chosen.filter((c) => c.projectId !== projectId), { projectId, versionMode: "latest", canEdit: false }] : this.chosen.filter((c) => c.projectId !== projectId);
	}

	setMode(projectId: string, versionMode: ShareVersionMode): void {
		this.chosen = this.chosen.map((c) => (c.projectId === projectId ? { ...c, versionMode } : c));
	}

	setEdit(projectId: string, canEdit: boolean): void {
		this.chosen = this.chosen.map((c) => (c.projectId === projectId ? { ...c, canEdit } : c));
	}

	body(): ResearchShareBody {
		return { scope: this.scope, projects: this.scope === "projects" ? this.chosen : [], agentsCanCite: this.agentsCanCite };
	}

	/** Save; `org` moves the files to the org research library project first. */
	async save(): Promise<ResearchDetail | null> {
		const target = this.target;
		if (!target || this.saving) return null;
		this.saving = true;
		this.error = null;
		try {
			if (this.scope === "org" && target.scope !== "org") await this.io.moveToOrg(target.id);
			const detail = await this.io.share(target.id, this.body());
			this.open = false;
			return detail;
		} catch (err) {
			this.error = errorText(err);
			return null;
		} finally {
			this.saving = false;
		}
	}
}

/** What the Docs layout shares with the research pages and the doc page. */
export interface ResearchApp {
	/** Null in the `all` scope. */
	library: ResearchLibrary | null;
	org: OrgResearchState;
	share: ShareFlow;
	ask: ResearchAskState;
	/** The person may ask for research here. */
	readonly canAsk: boolean;
	/** The projects an agent can research in, when the page is not of one. */
	readonly askIn: { value: string; label: string }[];
	/** The project of the scope (null for `all`). */
	readonly project: Project | null | undefined;
	readonly orgName: string;
	/** Where a research doc opens from this scope. */
	href(r: Pick<ResearchRow, "docId" | "homeProjectId">): string;
	/** The research page of this scope, with an address query. */
	pageHref(query?: string): string;
	/** An agent's chat. */
	chatHref(chatId: string): string;
}

const RESEARCH_APP = Symbol("research-app");

export function setResearchApp(app: ResearchApp): ResearchApp {
	return setContext(RESEARCH_APP, app);
}

export function getResearchApp(): ResearchApp | undefined {
	return getContext<ResearchApp | undefined>(RESEARCH_APP);
}
