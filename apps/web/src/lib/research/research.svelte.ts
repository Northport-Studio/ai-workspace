/**
 * The research library's systems (wave 17): a project's library (own, shared with it, the org's), the org's research,
 * one research doc's detail, and the Share research and Research a topic flows. The Docs layout makes them and shares
 * them by context; the components get what they show as props.
 */
import { getContext, setContext } from "svelte";
import type { OrgResearch, Project, ResearchCounts, ResearchDetail, ResearchRequest, ResearchRequestResult, ResearchShareBody, ShareVersionMode } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { researchApi } from "./research-api.ts";
import { REQUEST_DEPTHS, SCOPE_QUERY, type ReadDepth, type ResearchRow, type ScopeMode } from "./research.ts";

export type ResearchIO = Pick<typeof researchApi, "list" | "org" | "get" | "patch" | "share" | "moveToOrg" | "request" | "refresh">;

/** A project's library: what the scope switch asks for, the rows and counts the API sends. */
export class ResearchLibrary {
	rows = $state.raw<ResearchRow[]>([]);
	counts = $state.raw<ResearchCounts | null>(null);
	libraryProjectId = $state<string | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	mode = $state<ScopeMode>("withShared");
	/** Research ids with a refresh asked for in this visit. */
	refreshing = $state.raw<ReadonlySet<string>>(new Set());
	#seq = 0;

	constructor(
		private readonly projectId: () => string | null,
		private readonly io: ResearchIO = researchApi,
	) {}

	/** The rows, with the ones being refreshed marked. */
	get shown(): ResearchRow[] {
		const busy = this.refreshing;
		return busy.size ? this.rows.map((r) => (busy.has(r.id) ? { ...r, refreshing: true } : r)) : this.rows;
	}

	async load(): Promise<void> {
		const project = this.projectId();
		if (!project) return;
		const seq = ++this.#seq;
		try {
			const list = await this.io.list(project, { scope: SCOPE_QUERY[this.mode], limit: 500 });
			if (seq !== this.#seq) return;
			this.rows = list.research;
			this.counts = list.counts;
			this.libraryProjectId = list.libraryProjectId;
			this.error = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loaded = true;
		}
	}

	setMode(mode: ScopeMode): void {
		if (mode === this.mode) return;
		this.mode = mode;
		void this.load();
	}

	byDoc(docId: string): ResearchRow | undefined {
		return this.rows.find((r) => r.docId === docId);
	}

	/** Refresh research: an agent re-checks it and updates the same doc as a new version, working in this project. */
	async refresh(rows: readonly Pick<ResearchRow, "id">[]): Promise<{ started: number; failed: string | null }> {
		const project = this.projectId();
		if (!project || !rows.length) return { started: 0, failed: null };
		this.refreshing = new Set([...this.refreshing, ...rows.map((r) => r.id)]);
		let started = 0;
		let failed: string | null = null;
		for (const r of rows) {
			try {
				await this.io.refresh(r.id, { projectId: project });
				started++;
			} catch (err) {
				failed = errorText(err);
				const next = new Set(this.refreshing);
				next.delete(r.id);
				this.refreshing = next;
			}
		}
		return { started, failed };
	}
}


/** The org's research: made at org level, shared by projects, and each project's part. */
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

export type RequestWho = "project" | "chosen" | "org";

/** The Research a topic dialog: the brief an agent researches from. */
export class RequestFlow {
	open = $state(false);
	topic = $state("");
	purpose = $state("");
	depth = $state<ReadDepth>("details");
	who = $state<RequestWho>("project");
	sources = $state.raw<string[]>(["Web", "Papers and talks", "Our repos"]);
	/** Where the agent files it ("Rendering / Shadows"); the person may change it. */
	filing = $state("");
	keepFresh = $state(true);
	examples = $state(false);
	sending = $state(false);
	error = $state<string | null>(null);

	constructor(
		private readonly projectId: () => string | null,
		private readonly io: ResearchIO = researchApi,
	) {}

	show(topic = "", filing = ""): void {
		this.topic = topic;
		this.filing = filing;
		this.purpose = "";
		this.error = null;
		this.open = true;
	}

	close(): void {
		this.open = false;
	}

	toggleSource(source: string, on: boolean): void {
		this.sources = on ? [...new Set([...this.sources, source])] : this.sources.filter((s) => s !== source);
	}

	get ready(): boolean {
		return this.topic.trim().length > 0 && !!this.projectId();
	}

	body(): ResearchRequest {
		const depth = REQUEST_DEPTHS.find((d) => d.value === this.depth)!;
		const purpose = [this.purpose.trim(), this.who === "chosen" ? "Share it with the projects chosen when it is filed." : ""].filter(Boolean).join("\n\n");
		return {
			topic: this.topic.trim(),
			...(purpose ? { purpose } : {}),
			depth: this.depth,
			layer: depth.layer,
			scope: this.who === "org" ? "org" : "project",
			sources: this.sources,
			...(this.filing.trim() ? { filing: this.filing.trim() } : {}),
			...(this.keepFresh ? { refreshDays: 90 } : {}),
			examples: this.examples,
			start: true,
		};
	}

	async send(): Promise<ResearchRequestResult | null> {
		const project = this.projectId();
		if (!project || !this.ready || this.sending) return null;
		this.sending = true;
		this.error = null;
		try {
			const result = await this.io.request(project, this.body());
			this.open = false;
			return result;
		} catch (err) {
			this.error = errorText(err);
			return null;
		} finally {
			this.sending = false;
		}
	}
}

/** What the Docs layout shares with the research pages and the doc page. */
export interface ResearchApp {
	/** Null in the `all` scope. */
	library: ResearchLibrary | null;
	org: OrgResearchState;
	share: ShareFlow;
	request: RequestFlow;
	/** The project of the scope (null for `all`). */
	readonly project: Project | null | undefined;
	readonly orgName: string;
	/** Where a research doc opens from this scope. */
	href(r: Pick<ResearchRow, "docId" | "homeProjectId">): string;
	/** The research page of this scope, with an address query. */
	pageHref(query?: string): string;
	/** A project's label colour (1–10), from its colour. */
	projectHue(projectId: string): number;
}

const RESEARCH_APP = Symbol("research-app");

export function setResearchApp(app: ResearchApp): ResearchApp {
	return setContext(RESEARCH_APP, app);
}

export function getResearchApp(): ResearchApp | undefined {
	return getContext<ResearchApp | undefined>(RESEARCH_APP);
}
