/**
 * The Studio page's state: the mod's `<mod>.*` entities, the org's Showcase setting and design brief (mod kv, scope
 * org), the tab, the open video, and the writes (Showcase, Start a video, Dismiss, Save as template, Make one like
 * this, the outdated check when the Library opens). Agents write the same entities through the mod's actions.
 *
 * Every name is the mod's own, from the id it runs under: a copy of the Studio folder under another name keeps its
 * own videos, clips and settings, and By Yard's Studio never sees them.
 */
import type { StoredEntity } from "@yard/shared/contract";
import { api, unwrap } from "@yard/web/lib/api.ts";
import { errorText } from "@yard/web/lib/format/nav.ts";
import { runModWithApproval } from "@yard/web/lib/mods/run-action.ts";
import { toasts } from "@yard/web/lib/state/toasts.svelte.ts";
import type { WorkspaceSession } from "@yard/web/lib/state/workspace.svelte.ts";
import { navKey } from "@yard/web/lib/workspace/mod-nav.ts";
import {
	clipRows,
	DEFAULT_SHOWCASE,
	FILTER_OF,
	KEPT,
	newestBuild,
	outdatedPlan,
	phraseRow,
	planFromTemplate,
	showcaseRow,
	showcaseSetting,
	sourceOf,
	STUDIO_PROJECT_INSTRUCTIONS,
	suggestions,
	templateFromPlan,
	textOf,
	titleOf,
	videoRows,
	type LibraryFilter,
	type ShowcaseSetting,
	type StudioTab,
	type VideoTab,
	type Suggestion,
} from "@yard/web/lib/studio/studio.ts";

/** The mod's kinds, without its id: `video` is `<mod>.video`. */
const KINDS = ["showcase", "video", "output", "template", "clip", "phrase"] as const;
type Kind = (typeof KINDS)[number];

export class StudioState {
	tab = $state<StudioTab>("pipeline");
	loaded = $state(false);
	error = $state<string | null>(null);
	entities = $state.raw<Record<Kind, StoredEntity[]>>({ showcase: [], video: [], output: [], template: [], clip: [], phrase: [] });
	showcase = $state.raw<ShowcaseSetting>(DEFAULT_SHOWCASE);
	brief = $state("");
	briefSaved = $state("");
	/** The tags pushed to the workspace's repositories since the Studio was on (org kv `builds`, kept by `<mod>.new-build`). */
	builds = $state.raw<string[]>([]);
	/** The video whose outputs show; null: the list. */
	videoId = $state<string | null>(null);
	/** ✦ Suggestions is open: closed until asked for. */
	suggestionsOpen = $state(false);
	busy = $state<string | null>(null);
	/** The Library's chips: All, Clips or Voice. */
	filter = $state<LibraryFilter>("all");
	/** The clip whose Source panel shows; null: the first outdated one, else the first. */
	clipId = $state<string | null>(null);
	/** An open video's tab: its plan or its outputs. */
	videoTab = $state<VideoTab>("outputs");
	/** The design brief shows as text to edit, not as swatches and words. */
	briefEditing = $state(false);
	/** The outdated check already ran for this load of the Library. */
	#checked = false;

	readonly #session: WorkspaceSession;
	/** The id of the mod the page is drawn for. */
	readonly mod: string;

	constructor(session: WorkspaceSession, mod: string) {
		this.#session = session;
		this.mod = mod;
	}

	/** One of the mod's names: `video` → `<mod>.video`. */
	#name(name: string): string {
		return `${this.mod}.${name}`;
	}

	get session(): WorkspaceSession {
		return this.#session;
	}

	get #ws(): string {
		return this.session.workspace!.id;
	}

	get canEdit(): boolean {
		return this.session.canEdit;
	}

	readonly today = new Date().toISOString().slice(0, 10);
	readonly worthShowing = $derived(this.entities.showcase.map(showcaseRow).filter((s) => s.state === "new"));
	readonly inTheWorks = $derived(videoRows(this.entities.video, this.entities.output).filter((v) => v.state !== "done"));
	readonly videos = $derived(videoRows(this.entities.video, this.entities.output));
	readonly video = $derived(this.videos.find((v) => v.id === this.videoId) ?? null);
	readonly templates = $derived(this.entities.template.map((t) => ({ id: t.id, title: titleOf(t), sections: textOf(t) })));
	/** The newest build: a tag pushed, or one a clip or flagged item was captured on. Footage older than it is outdated. */
	readonly newest = $derived(newestBuild([...this.builds, ...[...this.entities.clip, ...this.entities.showcase].map((e) => sourceOf(e).build)]));
	readonly clips = $derived(clipRows(this.entities.clip, this.newest));
	readonly phrases = $derived(this.entities.phrase.map((p) => phraseRow(p, this.today)));
	readonly suggestions = $derived<Suggestion[]>(suggestions({ showcase: this.worthShowing, videos: this.videos, clips: this.clips, phrases: this.phrases }));
	/** The clips, music and graphics the Library's filter shows. */
	readonly shown = $derived(this.clips.filter((c) => this.filter === "all" || FILTER_OF[c.asset] === this.filter));
	readonly clip = $derived(this.shown.find((c) => c.id === this.clipId) ?? this.shown.find((c) => c.outdated) ?? this.shown[0] ?? null);
	/** What the bottom line says: where the tab's things live and how many there are. */
	readonly statusLine = $derived.by(() => {
		const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
		if (this.tab === "videos" && this.video) return `studio/videos/ · ${this.video.title} · ${plural(this.video.outputs.length, "output")}`;
		if (this.tab === "library" && this.filter === "voice") return `studio/voice/ · ${plural(this.phrases.length, "phrase")} · ${plural(this.phrases.reduce((n, p) => n + p.takes.length, 0), "take")}`;
		if (this.tab === "library" && this.filter === "music") return `studio/music/ · ${plural(this.shown.length, "track")}`;
		if (this.tab === "library" && this.filter === "graphics") return `studio/graphics/ · ${plural(this.shown.length, "graphic")}`;
		if (this.tab === "library") return `studio/clips/ · ${plural(this.shown.length, "item")}${this.newest ? ` · ${this.shown.filter((c) => c.outdated).length} older than ${this.newest}` : ""}`;
		if (this.tab === "templates") return `studio/ · ${plural(this.videos.length, "video")} · ${plural(this.templates.length, "template")}`;
		return `studio/ · ${plural(this.videos.length, "video")} · ${plural(this.clips.length + this.phrases.length, "asset")}`;
	});

	/** A project by id, for "From Boss phase 2"; a closed project is not among them, and only its id is kept. */
	project(id: string | null | undefined): { title: string; slug: string } | null {
		const found = id ? this.session.containers.find((c) => c.id === id) : undefined;
		return found ? { title: found.title, slug: found.slug } : null;
	}

	async load(): Promise<void> {
		try {
			const lists = await Promise.all(KINDS.map((kind) => unwrap(api.GET("/v1/workspaces/{ws}/entities", { params: { path: { ws: this.#ws }, query: { kind: this.#name(kind), limit: 200 } } }))));
			this.entities = Object.fromEntries(KINDS.map((kind, i) => [kind, lists[i]!.entities])) as Record<Kind, StoredEntity[]>;
			const [setting, brief, builds] = await Promise.all(["showcase", "brief", "builds"].map((key) => unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}/kv/{key}", { params: { path: { ws: this.#ws, mod: this.mod, key }, query: { scope: "org" } } }))));
			this.showcase = showcaseSetting(setting!.value);
			this.builds = Array.isArray(builds!.value) ? builds!.value.filter((b): b is string => typeof b === "string") : [];
			this.brief = this.briefSaved = typeof brief!.value === "string" ? brief!.value : "";
			// Its row's count (`badge` in mod.json), said again at once instead of at the next move between places.
			this.session.setNavBadge(navKey(this.mod, "studio"), this.worthShowing.length ? { count: this.worthShowing.length } : null);
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
		if (this.tab === "library") await this.checkOutdated();
	}

	setTab(tab: StudioTab): void {
		this.tab = tab;
		this.videoId = null;
		this.suggestionsOpen = false;
		if (tab === "library" && this.loaded) void this.checkOutdated();
	}

	openVideo(id: string | null, tab: VideoTab = "outputs"): void {
		this.videoId = id;
		this.videoTab = tab;
	}

	/**
	 * Sends what was asked in the Studio's chat: it starts a Studio project, whose agent is told it is the Studio agent
	 * and works in studio/. Null when the project could not be made.
	 */
	send(text: string): Promise<unknown> {
		return this.session.askNewProject(text, { instructions: STUDIO_PROJECT_INSTRUCTIONS });
	}

	/** Asks the Studio agent: the text on the chat's composer, to edit and send. */
	ask(prompt: string): void {
		this.suggestionsOpen = false;
		this.session.draftInChat(prompt);
	}

	toggleSuggestions(open = !this.suggestionsOpen): void {
		this.suggestionsOpen = open;
	}

	/** Puts the suggestion on the chat's composer, to edit and send to the Studio agent. */
	useSuggestion(s: Suggestion): void {
		this.suggestionsOpen = false;
		this.session.draftInChat(s.prompt);
	}

	async #do(key: string, work: () => Promise<unknown>, done?: string): Promise<void> {
		this.busy = key;
		try {
			await work();
			if (done) toasts.show(done);
		} catch (err) {
			toasts.show(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	#set(entity: string, type: string, data: unknown) {
		return unwrap(api.PATCH("/v1/workspaces/{ws}/entities/{entity}/components/{type}", { params: { path: { ws: this.#ws, entity, type } }, body: { data } }));
	}

	#create(kind: string, components: Record<string, unknown>) {
		return unwrap(api.POST("/v1/workspaces/{ws}/entities", { params: { path: { ws: this.#ws } }, body: { kind, components } }));
	}

	async setShowcase(next: Partial<ShowcaseSetting>): Promise<void> {
		const value = { ...this.showcase, ...next };
		const before = this.showcase;
		this.showcase = value;
		await this.#do("showcase", async () => {
			try {
				await unwrap(api.PUT("/v1/workspaces/{ws}/mods/{mod}/kv/{key}", { params: { path: { ws: this.#ws, mod: this.mod, key: "showcase" }, query: { scope: "org" } }, body: { value } }));
			} catch (err) {
				this.showcase = before;
				throw err;
			}
		});
	}

	async saveBrief(): Promise<void> {
		const value = this.brief;
		await this.#do("brief", async () => {
			await unwrap(api.PUT("/v1/workspaces/{ws}/mods/{mod}/kv/{key}", { params: { path: { ws: this.#ws, mod: this.mod, key: "brief" }, query: { scope: "org" } }, body: { value } }));
			this.briefSaved = value;
		}, "Design brief saved");
	}

	/** Starts a video from a Worth showing item: a draft video with its pitch, and the item marked as drafting. */
	async startVideo(id: string): Promise<void> {
		const item = this.worthShowing.find((s) => s.id === id);
		if (!item) return;
		await this.#do(id, async () => {
			const plan = `## ${item.title}\n\n${item.pitch}${item.clip ? `\n\nShot: ${item.clip}` : ""}`;
			await this.#create(this.#name("video"), { Title: { text: item.title }, Status: { state: "drafting", label: "Drafting", tone: "info" }, Text: { markdown: plan }, Tags: { tags: [`showcase:${id}`, ...(item.projectId ? [`project:${item.projectId}`] : [])] } });
			await this.#set(id, "Status", { state: "drafting", label: "Drafting", tone: "info" });
			await this.load();
		}, `Started a video: ${item.title}`);
	}

	async dismiss(id: string): Promise<void> {
		await this.#do(id, async () => {
			await this.#set(id, "Status", { state: "dismissed", label: "Dismissed", tone: "neutral" });
			await this.load();
		});
	}

	/** Keeps the video's shape as a template (through `<mod>.save-template`, as the Studio agent does). */
	async saveTemplate(videoId: string): Promise<void> {
		const video = this.videos.find((v) => v.id === videoId);
		if (!video) return;
		await this.#do(`template:${videoId}`, async () => {
			await runModWithApproval(this.#ws, this.#name("save-template"), { video: videoId, title: video.title, sections: templateFromPlan(video.plan) });
			await this.load();
		}, `Saved “${video.title}” as a template`);
	}

	/** + New video: an empty draft, opened on its plan. */
	async newVideo(): Promise<void> {
		await this.#do("new", async () => {
			const made = await this.#create(this.#name("video"), { Title: { text: "New video" }, Status: { state: "idea", label: "Idea", tone: "neutral" }, Text: { markdown: "## Hook (0:03)\n\n## The point (0:20)\n\n## Call to action (0:05)" } });
			await this.load();
			this.tab = "videos";
			this.openVideo(made.id, "plan");
		});
	}

	/** Approve all: every output that needs a look follows the master again, as it is now. */
	async approveAll(videoId: string): Promise<void> {
		const video = this.videos.find((v) => v.id === videoId);
		if (!video) return;
		await this.#do(`approve:${videoId}`, async () => {
			for (const o of video.outputs.filter((o) => o.state === "needs a look")) await this.#set(o.id, "Status", { state: "follows", label: "Follows master", tone: "success" });
			if (video.state === "needs review") await this.#set(videoId, "Status", { state: "drafting", label: "Drafting", tone: "info" });
			await this.load();
		}, `Approved the outputs of “${video.title}”`);
	}

	/** Keep as is: the clip stays on its build, and is no longer marked outdated. */
	async keepClip(clipId: string): Promise<void> {
		const clip = this.entities.clip.find((c) => c.id === clipId);
		if (!clip) return;
		const tags = ((clip.components.Tags?.data as { tags?: string[] } | undefined)?.tags ?? []).filter((t) => !t.startsWith("older than"));
		await this.#do(clipId, async () => {
			await this.#set(clipId, "Tags", { tags: [...tags, KEPT] });
			await this.load();
		}, "Kept as is");
	}

	/** Make one like this: a draft video with the template's sections. */
	async makeFromTemplate(templateId: string): Promise<void> {
		const template = this.templates.find((t) => t.id === templateId);
		if (!template) return;
		await this.#do(templateId, async () => {
			const made = await this.#create(this.#name("video"), { Title: { text: `New ${template.title}` }, Status: { state: "drafting", label: "Drafting", tone: "info" }, Text: { markdown: planFromTemplate(template.title, template.sections) }, Tags: { tags: [`template:${templateId}`] } });
			await this.load();
			this.tab = "videos";
			this.openVideo(made.id, "plan");
		}, `Made a draft from “${template.title}”`);
	}

	/**
	 * The outdated check, when the Library opens: clips older than the newest build get a tag, and the outputs of
	 * unpublished videos that use them need a look, with the reason. The server runs the same check when a tag is
	 * pushed (`repo.tag`); this catches what a tag did not, such as a clip added from an older build since.
	 */
	async checkOutdated(): Promise<void> {
		if (this.#checked || !this.canEdit) return;
		this.#checked = true;
		const plan = outdatedPlan(this.entities.clip, this.entities.video, this.entities.output, this.newest);
		if (!plan.clips.length && !plan.outputs.length) return;
		try {
			for (const clip of plan.clips) await this.#set(clip.id, "Tags", { tags: clip.tags });
			for (const output of plan.outputs) {
				await this.#set(output.id, "Status", { state: "needs a look", label: "Needs a look", tone: "warning" });
				await this.#set(output.id, "Text", { markdown: output.reason });
			}
			for (const videoId of plan.videos) await this.#set(videoId, "Status", { state: "needs review", label: "Needs review", tone: "warning" });
			await this.load();
			if (plan.outputs.length) toasts.show(`${plan.outputs.length} ${plan.outputs.length === 1 ? "output needs" : "outputs need"} a look: footage from an older build`);
		} catch (err) {
			toasts.show(errorText(err), "error");
		}
	}
}
