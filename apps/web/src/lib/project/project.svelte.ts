/**
 * One project's page: which project the address names, which tab shows, its document (`ContainerView`), its chat's
 * place beside the work, and everything its tabs and menu do. The route and the parts under `lib/project` draw this;
 * they hold no state of their own beyond a popover being open.
 */
import { PaneStack } from "#lib/workspace/pane.svelte.ts";
import { plural } from "@yard/shared";

import { CrewState } from "#lib/crew/crew.svelte.ts";
import { tick, untrack } from "svelte";
import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
import { page } from "$app/state";
import type { Block } from "@yard/shared/canvas";
import type { AttachmentKeptAs, AttachmentsSince, ReviewChange } from "@yard/shared/contract";
import type { ProjectContextChip, ProjectHeaderPerson, SelectOption, WorkRef } from "@yard/shared/ui";
import { baseName } from "#lib/container/git-ladder.ts";
import { api, unwrap } from "#lib/api.ts";
import { AppsView } from "#lib/apps/apps.svelte.ts";
import { askToSetUpApps } from "#lib/apps/setup.ts";
import { displayUrl } from "#lib/canvas/canvas.svelte.ts";
import { LightboxState, type ViewerImage } from "#lib/chat/image-viewer.svelte.ts";
import { ProjectOutputs } from "#lib/monitors/outputs.svelte.ts";
import { ProjectScreens } from "./screens.svelte.ts";
import { chatFilesOf, fileHref } from "#lib/chat/file-links.svelte.ts";
import { fileTarget, rootKey, type CodeRoot } from "#lib/code/roots.ts";
import { WorkbenchState } from "#lib/code/workbench.svelte.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import { projectPreviews } from "#lib/container/previews.svelte.ts";
import { ProjectAttachments } from "#lib/container/project-attachments.svelte.ts";
import { projectScreenshots } from "#lib/container/project-screenshots.ts";
import { BLOCK_KIND, gitLadder, givenRows, isMade, linkedItemsOf, linkedLine, specOutline, startedLine, type LinkedItemRef } from "#lib/container/project-page.ts";
import { ContainerView } from "#lib/container/view.svelte.ts";
import { READ_ONLY_CHECKOUT } from "#lib/files/files.svelte.ts";
import { libraryHref } from "#lib/library/screen.svelte.ts";
import { ProjectModSwitches } from "#lib/mods/project-mods.svelte.ts";
import { digestOptIn } from "#lib/review/digest-optin.svelte.ts";
import { REVIEW_TABS, type ReviewTab } from "#lib/review/ReviewSection.svelte";
import { ReviewDigestState } from "#lib/review/review-digest.svelte.ts";
import { agentAtWork, openCriteria, type ContainerDto } from "#lib/state/containers.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import { placeName } from "#lib/state/sheets.svelte.ts";
import { viewport } from "#lib/state/viewport.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { prototypeHref } from "#lib/workspace/nav-items.svelte.ts";
import { tabHref } from "#lib/workspace/places.ts";
import { projectStatus } from "#lib/workspace/project-groups.ts";
import type { WorkspaceShell } from "#lib/workspace/shell.ts";
import { relativeTime } from "#lib/workspace/time.ts";
import { EntityLinked } from "#lib/links/entity-linked.svelte.ts";
import { criteriaNarrowed, projectCriteriaHref, projectRedirect, projectSectionOf, projectViewHref, projectViewOf, sectionTab, type ProjectViewId } from "#lib/workspace/views.svelte.ts";
import { ChangesSystem } from "./changes.svelte.ts";
import { DiffReview } from "./diff-review.svelte.ts";
import { viewRegistry } from "#lib/views/registry.svelte.ts";
import { firstWorkTab, modTabOf, modTabs, modTabValue, MORE_VIEW_LABEL, MORE_VIEWS, rowTabIds, workTab, workTabCount, workTabDiff, workTabIds } from "./work-tabs.ts";
import { appsStatus } from "./apps-status.ts";
import { attachmentRows, workRefOf } from "./attachment-rows.ts";
import { SubProjects } from "./sub-projects.svelte.ts";
import { CHAT_BOTTOM, dockHeight, loadChatDock, saveChatDock, type ChatDockState } from "./chat-dock.ts";

export interface RootChoice extends SelectOption {
	root: CodeRoot;
	readonly?: boolean;
}
type AskChip = { id: string; label: string; change?: { repo: string; changeId: string; headSha: string } };

/** Below this the chat is not a column beside the work but opens over it. */
export const NARROW_BELOW = 900;
const CHAT_WIDTH_KEY = "yard:project-chat-width";
function storedWidth(): number | null {
	try {
		const value = Number(localStorage.getItem(CHAT_WIDTH_KEY));
		return value > 0 ? value : null;
	} catch {
		return null;
	}
}
const AGENT_NAMES: Record<string, string> = { claude: "Claude Code", codex: "Codex", cursor: "Cursor", fake: "Scripted agent" };
/** The chat column: its narrowest, and its widest share of the row. */
export const CHAT_COLUMN = { min: 320, share: 0.36, max: 0.6 } as const;

export class ProjectPage {
	session!: WorkspaceSession;
	shell!: WorkspaceShell;

	constructor(session: WorkspaceSession, shell: WorkspaceShell) {
		this.session = session;
		this.subProjects = new SubProjects(session, () => this.container?.id ?? null);
		this.screens = new ProjectScreens(session, () => this.view?.canvas ?? null);
		this.shell = shell;
	}

	/** The Screens tab: the prototype and screen picked, and the picked prototype's review. */
	readonly screens: ProjectScreens;

	readonly slug = $derived(page.params.container ?? "");
	readonly base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	readonly containers = $derived(this.session.containerState!);
	readonly container = $derived(this.containers.bySlug(this.slug));
	/** The project is finished: its worktrees and box are gone, it is listed under Done, readable, and it can be reopened. */
	readonly closed = $derived(this.container ? null : this.containers.closedBySlug(this.slug));
	readonly canEdit = $derived(this.session.canEdit);
	readonly offline = $derived(!this.session.runnerOnline);
	readonly phone = $derived(viewport.phone);
	/** The page's width as drawn (0 until it is): a split pane is narrower than the window. */
	width = $state(0);
	/** No room for the chat beside the work (below 900px of the pane it is in): the header's Chat opens it over the work. */
	readonly narrow = $derived((this.width || viewport.width) < NARROW_BELOW);


	// ── Finding the project ───────────────────────────────────────────
	gone = $state<string | null>(null);
	lookupError = $state<string | null>(null);
	readonly missing = $derived(!this.container && !this.closed && this.gone === this.slug);

	// ── Sub-projects ──────────────────────────────────────────────────
	/** Its parents, top first, for the breadcrumb over the title (open ones only: a closed parent is not linked). */
	readonly parents = $derived.by(() => {
		const out: { title: string; href: string }[] = [];
		const seen = new Set<string>();
		let at = this.container?.parentId ? this.containers.byId(this.container.parentId) : null;
		while (at && !seen.has(at.id) && out.length < 5) {
			seen.add(at.id);
			out.unshift({ title: at.title || at.slug, href: this.session.containerHref(at.slug) });
			at = at.parentId ? this.containers.byId(at.parentId) : null;
		}
		return out;
	});
	/** The Sub-projects card of the Overview: its list, selection and bulk bar. One per project page. */
	readonly subProjects: SubProjects;
	/** "Move under…": the picker is open. */
	moving = $state(false);

	// ── The status and the head ───────────────────────────────────────
	readonly status = $derived(this.container ? projectStatus(this.container) : null);
	readonly specPage = $derived(!!this.container && this.container.flow === "spec" && (this.container.status === "creating" || this.container.status === "draft"));
	readonly started = $derived(!!this.container && !this.specPage);
	readonly headStatus = $derived.by(() => {
		const status = this.status;
		if (!status) return { label: "", tone: "neutral" as const };
		const label = status.kind === "creating" && this.specPage ? "Writing spec" : status.kind === "draft" && this.specPage ? "Spec to review" : status.label;
		const tone = status.kind === "creating" && this.specPage ? ("info" as const) : status.kind === "draft" && this.specPage ? ("warn" as const) : status.tone;
		return { label, tone, kind: status.kind, title: this.container?.agentState === "error" ? (this.container.error ?? undefined) : undefined };
	});
	/** The agents on it: who its next turn runs on, the one logo per provider. */
	readonly agents = $derived(this.container?.agent.provider ? [this.container.agent.provider] : []);
	readonly faces = $derived.by((): ProjectHeaderPerson[] => {
		const seen = new Map<string, ProjectHeaderPerson>();
		for (const person of this.session.people) if (person.view === this.slug) seen.set(person.userId, { id: person.userId, name: person.name });
		return [...seen.values()];
	});

	/** The work beside the chat is put away: Show the work brings it back. */
	big = $state(false);
	/** On a narrow window chat and work take turns. */
	pane = $state<"chat" | "work">("work");

	toggleBig = () => (this.big = !this.big);
	showChat = () => {
		if (this.narrow) this.pane = "chat";
		else this.big = false;
	};
	/** The chat is on screen: always as a column, when opened below 900px. */
	readonly chatShown = $derived(!this.narrow || this.pane === "chat");
	/** The chat column's width, as dragged (kept in this browser); null: its share of the row. */
	chatWidth = $state<number | null>(storedWidth());
	setChatWidth = (width: number | null) => {
		this.chatWidth = width === null ? null : Math.round(width);
		try {
			if (width === null) localStorage.removeItem(CHAT_WIDTH_KEY);
			else localStorage.setItem(CHAT_WIDTH_KEY, String(this.chatWidth));
		} catch {
			// Storage off (a private window): the width lasts as long as the page.
		}
	};
	columnWidth = (row: number) => Math.round(Math.min(Math.max(this.chatWidth ?? row * CHAT_COLUMN.share, CHAT_COLUMN.min), row * CHAT_COLUMN.max));
	/** The chat docked at the bottom of the pane (plan 8): its height as dragged, and folded to one line. */
	chatDock = $state<ChatDockState>(loadChatDock());
	chatHeightIn = (body: number) => dockHeight(body, this.chatDock.height);
	setChatHeight = (height: number | null) => {
		this.chatDock = { ...this.chatDock, height: height === null ? null : Math.max(CHAT_BOTTOM.min, Math.round(height)) };
		saveChatDock(this.chatDock);
	};
	toggleChatFold = (folded = !this.chatDock.folded) => {
		this.chatDock = { ...this.chatDock, folded };
		saveChatDock(this.chatDock);
	};
	/** The agent's open question, in a line, for the banner shown while the chat is closed. */
	readonly question = $derived(this.session.chat?.openQuestions?.questions[0]?.question ?? null);
	/** Who the project's agent is, as the chat and the header name it. */
	readonly agentLabel = $derived(AGENT_NAMES[this.container?.agent.provider ?? ""] ?? "The agent");

	// ── Open app ──────────────────────────────────────────────────────
	/** Where Open app goes: the first address of a running app, else a published port; null with why it cannot. */
	readonly openApp = $derived.by((): { href: string | null; reason: string | null } => {
		if (this.offline) return { href: null, reason: "The app is stopped while the computer is offline" };
		const running = (this.apps?.apps ?? []).flatMap((app) => (app.instance && (app.instance.state === "running" || app.instance.state === "sleeping") ? app.instance.urls : []));
		const href = running[0]?.url ?? this.previews?.published[0]?.url ?? null;
		return href ? { href, reason: null } : { href: null, reason: this.appsBadge ? "The app is not running. Start it on App" : "No app runs on this branch yet" };
	});
	/** Overview, the full context and the crew: not tabs, opened from the project menu. */
	readonly moreViews = $derived(MORE_VIEWS.filter((id) => this.tabIds.includes(id)).map((id) => ({ id, label: MORE_VIEW_LABEL[id] ?? id })));

	// ── Repositories it can still get ─────────────────────────────────
	readonly sources = $derived(this.container ? sourcesOf(this.container.workspaceId) : null);
	readonly addable = $derived.by(() => {
		const container = this.container;
		const sources = this.sources;
		return container && sources ? sources.repos.filter((mounted) => mounted.status !== "error" && !container.repos.some((repo) => repo.repoId === mounted.repo.id)).map((mounted) => ({ repoId: mounted.repo.id, fullName: mounted.repo.fullName })) : [];
	});
	attaching = $state<string | null>(null);
	repoAnchor = $state<HTMLElement | null>(null);
	async attachRepo(repoId: string, mode: "worktree" | "readonly") {
		const container = this.container;
		if (!container || this.attaching) return;
		this.attaching = repoId;
		const ok = await this.containers.attachRepos(container.id, [{ repoId, mode }]);
		this.attaching = null;
		if (ok) this.session.toast(mode === "worktree" ? "Worktree ready" : "Repository added, read-only");
		else this.session.toast(this.containers.error ?? "The repository could not be added.", "error");
	}

	// ── Implementing its screens ──────────────────────────────────────
	/** It has screens and no worktree yet: the next step is Implement. */
	get canImplement(): boolean {
		return this.canEdit && !!this.container && this.prototypeCount > 0 && this.worktrees.length === 0 && this.container.status !== "done";
	}
	readonly implementRepos = $derived(this.addable.map((repo) => ({ id: repo.repoId, name: repo.fullName.split("/").pop() ?? repo.fullName, ticked: this.addable.length === 1 })));
	/** The same project goes on: a worktree in each repository, and its agent is told to build the kept screens. */
	async implement(title: string, blockId: string | null, repoIds: string[]): Promise<boolean> {
		const container = this.container;
		if (!container) return false;
		if (repoIds.length && !(await this.containers.attachRepos(container.id, repoIds.map((repoId) => ({ repoId, mode: "worktree" as const }))))) {
			this.session.toast(this.containers.error ?? "The worktrees could not be made.", "error");
			return false;
		}
		const sent = await this.session.askProject(container.slug, `Implement the screens of “${title}”: build the kept ones, as they are after the comments on them, in ${repoIds.length ? "the worktrees you now have" : "this project"}. Leave out the screens marked not kept.`, blockId ? [blockId] : []);
		if (!sent) this.session.toast("The agent could not be asked.", "error");
		return sent;
	}

	// ── The project's document ────────────────────────────────────────
	readonly viewer = $derived(this.session.workspace?.role === "viewer");
	// While the runner is still building the project its directory is not there to open; the agent starting means it is.
	readonly openable = $derived(!!this.container && (this.container.status !== "creating" || this.container.agentState === "running" || this.container.agentState === "awaiting_input"));
	view = $state.raw<ContainerView | null>(null);

	// ── Blocks picked from a board ────────────────────────────────────
	picking = $state(false);
	readonly linking = $derived(!!this.container && !!this.containers.isBusy(this.container.id, "link"));
	async linkPicked(refs: WorkRef[]) {
		const container = this.container;
		if (!container || refs.length === 0) return;
		const tabs = new Map<string | null, string[]>();
		for (const ref of refs) tabs.set(ref.sheetId ?? null, [...(tabs.get(ref.sheetId ?? null) ?? []), ref.id]);
		let added = 0;
		for (const [sheetId, ids] of tabs) {
			if (await this.containers.link(container.id, ids, sheetId)) added += ids.length;
			else this.session.toast(this.containers.error ?? "The blocks could not be added.", "error");
		}
		if (added === 0) return;
		this.picking = false;
		this.session.toast(added === 1 ? "Added 1 block to the project" : `Added ${added} blocks to the project`);
	}
	async unlinkBlock(blockId: string) {
		const container = this.container;
		if (container && !(await this.containers.unlink(container.id, blockId))) this.session.toast(this.containers.error ?? "The block could not be removed from the project.", "error");
	}

	// ── The tabs ──────────────────────────────────────────────────────
	readonly asked = $derived(projectViewOf(page.url.searchParams));
	readonly worktrees = $derived((this.container?.repos ?? []).filter((repo) => repo.mode === "worktree" && !repo.worktreeRemoved));
	readonly repos = $derived(this.container?.repos.filter((repo) => !repo.worktreeRemoved) ?? []);
	readonly tabIds = $derived.by(() => {
		const container = this.container;
		if (!container) return [] as ProjectViewId[];
		return workTabIds({
			worktrees: container.repos.filter((repo) => repo.mode === "worktree").length,
			proof: !!container.reportAt || this.screenshots.length > 0,
			context: this.contextCount,
			plan: container.flow === "spec" || !!this.specText || container.criteria.total > 0,
			prototypes: this.prototypeCount,
			sheets: this.sheetItems.length,
			modSwitches: true,
		});
	});
	readonly tab = $derived.by((): ProjectViewId => {
		const asked = this.asked;
		// An address asking for a tab that is not there yet (its first data is on its way) still shows it.
		if (asked) return asked;
		return firstWorkTab(this.tabIds, this.specPage);
	});
	/** The files changed on the Changes tab, once its git has been read (null before). */
	get changedFiles(): number | null {
		const git = this.changes.git;
		return git?.loaded ? git.files.length : null;
	}
	/** The worktrees' lines added and removed: the Changes tab's badge until its git has been read. */
	readonly diff = $derived(workTabDiff(this.container?.repos ?? []));
	/** The view a mod's tab shows (`?tab=mod:<mod>/<view>`), or null on one of Yard's own tabs. */
	readonly modTab = $derived(modTabOf(page.url.searchParams.get("tab")));
	/** The tab the row marks: a mod's while one is open, else Yard's own. */
	readonly tabValue = $derived(this.modTab ? modTabValue(this.modTab) : this.tab);
	/** Each view mods add to a project (`project.tab`) is a tab of its own, with the name the mod gave it. */
	readonly modTabItems = $derived(modTabs(viewRegistry.forSlot("project.tab").map((entry) => ({ key: entry.key, mod: entry.mod, title: entry.view.title }))));
	readonly tabItems = $derived.by(() => {
		const tab = this.tab;
		const changed = this.changedFiles;
		const own = rowTabIds(this.tabIds, this.modTab ? "files" : tab);
		// A view opened from the menu (All context, Crew, Mods for this project) stays last, after the mods' tabs.
		const opened = !this.modTab && MORE_VIEWS.includes(tab) && own.at(-1) === tab ? own.pop() : undefined;
		const item = (id: ProjectViewId) => {
			const { label, icon } = workTab(id);
			const count = workTabCount(id, { holding: this.container ? openCriteria(this.container) : 0, context: this.contextCount, changed });
			const diff = id === "changes" && changed === null ? this.diff : null;
			const status = id === "apps" ? this.appsBadge : null;
			return { value: id as string, label: id === "apps" && this.container?.projectApps ? `${label} · Only here` : label, icon, href: this.hrefFor(id), ...(count ? { count } : {}), ...(diff ? { diff } : {}), ...(status ? { status } : {}) };
		};
		const mods = this.modTabItems.map((mod) => ({ value: mod.value, label: mod.label, icon: "puzzle" as const, href: `${this.hrefFor(null)}?tab=${encodeURIComponent(mod.value)}` }));
		return [...own.map(item), ...mods, ...(opened ? [item(opened)] : [])];
	});
	hrefFor = (next: ProjectViewId | null, root?: string) => projectViewHref(this.base, this.slug, next, root);
	go = (next: ProjectViewId) => {
		if (this.narrow) this.pane = "work";
		this.big = false;
		void goto(this.hrefFor(next), { reset: false, noScroll: true } as never);
	};
	/** Presses of "Review criteria": pressed again, it narrows the Plan tab again after its filters were cleared. */
	#criteriaAsked = $state(0);
	/** Set while the address asks for what holds the merge; `PlanTab` narrows to it on each new value. */
	readonly criteriaNarrow = $derived(criteriaNarrowed(page.url.searchParams) ? this.#criteriaAsked : null);
	/** Plan, narrowed to what holds the merge. */
	showCriteria = () => {
		if (this.narrow) this.pane = "work";
		this.big = false;
		this.#criteriaAsked++;
		void goto(projectCriteriaHref(this.base, this.slug), { reset: false, noScroll: true } as never);
	};
	/** A prototype (and maybe one of its screens) the Screens tab is asked to show; it takes it and clears it. */
	screensAsked = $state<{ blockId: string; screenId: string | null } | null>(null);
	/** The Screens tab on a prototype block of this project, at a screen when one is named (a screen pressed in the spec). */
	showScreens = (blockId: string, screenId?: string) => {
		this.screensAsked = { blockId, screenId: screenId ?? null };
		this.go("screens");
	};
	/** A prototype of the workspace that is not on this project's canvas, at its own page. */
	openPrototype = (id: string) => {
		const href = this.linkedHref({ kind: "prototype", id });
		if (href) void goto(href);
		else this.session.toast("That prototype cannot be found in this workspace.");
	};
	/** The Changes tab on a worktree, when one is meant. */
	async showGit(repo?: string) {
		if (this.narrow) this.pane = "work";
		this.big = false;
		await goto(this.hrefFor("changes"));
		if (!repo) return;
		const found = this.worktrees.find((one) => one.slug === repo);
		if (found) this.changes.picked = found.linkId;
	}

	readonly changes = new ChangesSystem({ containers: () => this.containers, container: () => this.container, toast: (text, tone) => this.session.toast(text, tone) });

	// ── The spec ──────────────────────────────────────────────────────
	readonly synced = $derived(!!this.view && this.view.canvas.sync === "synced");
	readonly specText = $derived(this.view && (this.synced || this.view.snapshot) ? this.view.specMarkdown : "");
	readonly outline = $derived(specOutline(this.specText));
	readonly criteria = $derived(this.view && this.synced && this.view.criteria && this.view.criteria.total > 0 ? this.view.criteria : (this.container?.criteria ?? { done: 0, total: 0 }));
	readonly savedLine = $derived.by(() => {
		const container = this.container;
		if (!container || container.status !== "draft") return "";
		const planned = container.specBlockId || container.unstarted ? "" : `Planned by the agent ${relativeTime(container.updatedAt)}.`;
		const sync = this.view?.canvas.sync;
		const saved = sync === "synced" ? (this.view?.canvas.readOnly ? "" : "Saved.") : sync === "unavailable" ? "Changes cannot be saved right now." : "";
		return [planned, saved].filter(Boolean).join(" ");
	});
	readonly mine = $derived(!!this.container?.createdBy && this.container.createdBy.id === this.session.user.id);
	requestOpen = $state(false);

	/** The document the project was made from: the spec block it started from is there. */
	readonly source = $derived.by(() => {
		const sheets = this.session.sheets;
		const container = this.container;
		if (!container || !sheets) return null;
		const place = container.specBlockId || container.sourceSheetId ? undefined : container.links.length ? this.session.blockIndex.placeOf(container.links[0]!) : undefined;
		if (!container.specBlockId && !container.sourceSheetId && !place) return null;
		const sheet = place ? place.sheet : sheets.byId(container.sourceSheetId);
		if (!sheet) return null;
		return { sheetId: sheet.id, place: placeName(sheet), label: `From ${placeName(sheet)}` };
	});
	/** "Started by Alex from 2 blocks in the docs, 2m ago." */
	readonly startedText = $derived(this.container ? startedLine({ by: this.container.createdBy?.name, blocks: this.container.links.length || undefined, place: this.source?.place, when: relativeTime(this.container.createdAt) }) : "");
	openSource = () => {
		const container = this.container;
		const source = this.source;
		if (!container || !source) return;
		if (container.specBlockId) this.session.showOnCanvasLater(container.specBlockId);
		void goto(tabHref(this.base, source.sheetId));
	};

	// ── Skipping a criterion ──────────────────────────────────────────
	async skipCriterion(text: string, reason: string): Promise<boolean> {
		if (!this.container) return false;
		const ok = await this.containers.skipCriterion(this.container.id, text, reason);
		if (ok) this.session.toast("Criterion skipped");
		else this.session.toast(this.containers.error ?? "The criterion could not be skipped.", "error");
		return ok;
	}
	/** Open criteria that hold up the merge: 0 when none do, they were accepted, or the project is not done. */
	readonly holding = $derived(this.container ? openCriteria(this.container) : 0);
	/** "Continue working" on what holds the merge: the agent starts again with the open criteria as its focus. */
	async continueOnCriteria(): Promise<boolean> {
		if (!this.container) return false;
		const ok = await this.containers.start(this.container.id, { focus: "open-criteria" });
		if (ok) this.session.toast("The agent is working on the open criteria");
		else this.session.toast(this.containers.error ?? "The agent could not be started.", "error");
		return ok;
	}
	/** "Accept as is": merging no longer waits for the open criteria; nothing is ticked. */
	async acceptCriteria(): Promise<boolean> {
		if (!this.container) return false;
		const ok = await this.containers.acceptCriteria(this.container.id);
		if (ok) this.session.toast("Accepted as it is, merging is open");
		else this.session.toast(this.containers.error ?? "The project could not be accepted.", "error");
		return ok;
	}
	async restoreCriterion(text: string) {
		if (!this.container) return;
		if (await this.containers.restoreCriterion(this.container.id, text)) this.session.toast("Criterion restored");
		else this.session.toast(this.containers.error ?? "The criterion could not be restored.", "error");
	}

	// ── Context ───────────────────────────────────────────────────────
	readonly contextBlocks = $derived((this.view?.canvas.topLevel ?? []).filter((block) => block.type !== "setup" && block.type !== "container" && block.type !== "chatlog" && block.type !== "mirror" && !(isMade(block.type) && !block.origin)));
	readonly linkedBlocks = $derived(this.contextBlocks.filter((block) => block.type !== "repo"));
	readonly linkedIds = $derived(new Set(this.container?.links ?? []));
	readonly attachedFiles = $derived(this.container?.attachments ?? []);
	readonly given = $derived.by(() => {
		// What is tracked as an attachment is listed there, with Live and Since then.
		const tracked = new Set((this.container?.attachments ?? []).map((file) => file.path));
		return givenRows(this.container?.context ?? []).filter((row) => !row.files.every((path) => tracked.has(path)));
	});
	readonly linkedItems = $derived(this.container ? linkedItemsOf(this.container) : []);
	readonly linkedWords = $derived(linkedLine(this.linkedItems));
	/** The things the agent is given and what it was linked to: the number on the head's paperclip. */
	readonly attachedCount = $derived((this.view ? this.linkedBlocks.length : (this.container?.links.length ?? 0)) + this.attachedFiles.length + this.given.length + this.linkedItems.length);
	/** What each attachment's origin did since it was copied: read when the tab shows, and again when it is asked. */
	since = $state.raw<AttachmentsSince | null>(null);
	async readSince() {
		const container = this.container;
		if (!container) return;
		try {
			this.since = await unwrap(api.GET("/v1/containers/{id}/attachments/since", { params: { path: { id: container.id } } }));
		} catch {
			this.since = null;
		}
	}
	async setKept(attachmentId: string, keptAs: AttachmentKeptAs) {
		const container = this.container;
		if (!container) return;
		try {
			await unwrap(api.PATCH("/v1/containers/{id}/attachments/{attachmentId}", { params: { path: { id: container.id, attachmentId } }, body: { keptAs } }));
			await this.containers.refresh(container.id);
		} catch (err) {
			this.session.toast(errorText(err), "error");
		}
	}
	/** Update: the copy becomes what the origin is now. Edits made to the copy are only discarded when that is what was asked. */
	async updateAttachment(attachmentId: string, force = false) {
		const container = this.container;
		if (!container) return;
		try {
			await unwrap(api.POST("/v1/containers/{id}/attachments/{attachmentId}/update", { params: { path: { id: container.id, attachmentId } }, body: { force } }));
			await Promise.all([this.containers.refresh(container.id), this.readSince()]);
			this.session.toast("Updated. The agent reads it at its next step.");
		} catch (err) {
			this.session.toast(errorText(err), "error");
		}
	}
	/** The attachments as the table draws them: what was given nested under what brought it, then files, then links. */
	readonly attachmentRows = $derived.by(() => attachmentRows({
		context: this.container?.context ?? [],
		files: this.attachedFiles,
		since: this.since,
		blocks: this.linkedBlocks.map((block) => ({ id: block.id, type: block.type, title: this.titleOf(block), sub: this.rowSub(block), ...(block.localEdit ? { edited: true } : {}) })),
		links: this.linkedItems.map((item) => ({ item, title: this.linkedTitle(item), closed: item.kind === "project" ? this.#projectWord(item.id) : "" })),
		sourceDoc: this.sourceDocExtra ? { id: this.sourceDocExtra, title: this.linkedTitle({ kind: "doc", id: this.sourceDocExtra }) } : null,
		docHref: (id) => this.linkedHref({ kind: "doc", id }),
	}));
	#projectWord = (id: string): string => {
		const found = this.containers.items.find((other) => other.id === id);
		if (found) return projectStatus(found).label;
		return this.containers.closed.some((other) => other.id === id) ? "Closed" : "";
	};
	/**
	 * The context row under the header: one chip per thing given (not what came along with it), with its kind (doc,
	 * prototype, upload) and the repositories with their branch. Removable when it can be taken out here.
	 */
	readonly contextChips = $derived.by((): ProjectContextChip[] => {
		const container = this.container;
		if (!container) return [];
		const chips: ProjectContextChip[] = this.attachmentRows.filter((row) => !row.depth).map((row) => {
			const block = row.key.startsWith("block:") ? this.linkedBlocks.find((one) => row.key === `block:${one.id}`) : null;
			const attachment = row.key.startsWith("attachment:") ? row.key.slice("attachment:".length) : null;
			const kind = block ? this.blockKind(block).toLowerCase() : attachment ? "upload" : row.ref.kind === "file" ? "file" : row.ref.kind;
			const removable = this.canEdit && (block ? this.linkedIds.has(block.id) : !!attachment);
			return { id: row.key, ref: row.ref, label: row.label, kind, ...(row.href ? { href: row.href } : {}), removable };
		});
		for (const repo of this.repos) chips.push({ id: `repo:${repo.linkId}`, ref: { kind: "repo", id: repo.repoId, label: repo.slug }, label: repo.slug, kind: repo.mode === "readonly" ? "read-only" : baseName(repo.base), icon: "repo", removable: false });
		return chips;
	});
	removeContext = (id: string) => {
		const container = this.container;
		if (!container) return;
		if (id.startsWith("block:")) void this.unlinkBlock(id.slice("block:".length));
		else if (id.startsWith("attachment:")) void this.attachments.remove(container.id, id.slice("attachment:".length));
	};
	/** The context row's "+ Add": blocks from a board, a repository, or files from the device. */
	addAnchor = $state<HTMLElement | null>(null);
	/** A phone's context row is folded behind "Context, N items". */
	contextOpen = $state(false);

	/** Add all to context: everything in the table goes in the context box, to start another project with. */
	addAllToContext() {
		const refs = this.attachmentRows.flatMap((row) => workRefOf(row.ref, row.label));
		this.session.work?.gather(refs);
	}

	readonly attachments = new ProjectAttachments({ toast: (text, tone) => this.session.toast(text, tone), refresh: (id) => this.containers.refresh(id) });
	titleOf = (block: Block) => this.view?.canvas.titleOf(block) || "Untitled";
	blockKind = (block: Block) => BLOCK_KIND[block.type] ?? "Block";
	rowSub = (block: Block) => {
		const place = this.session.blockIndex.placeOf(block.origin ?? block.id);
		const where = !place ? (block.origin ? "" : "Made in this project") : `In ${placeName(place.sheet)}`;
		const detail = block.type === "link" ? displayUrl(block.url) : block.type === "code" && block.repo ? `From ${block.repo}` : block.type === "file" || block.type === "image" ? block.file : [block.by, block.createdAt ? relativeTime(block.createdAt) : ""].filter(Boolean).join(", ");
		return [where, detail].filter(Boolean).join(", ");
	};
	linkedTitle = (item: LinkedItemRef) => {
		if (item.kind === "project") {
			const found = this.containers.items.find((other) => other.id === item.id);
			return found ? found.title || found.slug : (item.label ?? "Project");
		}
		if (item.kind === "file") return item.label || item.id.split("/").pop() || item.id;
		return item.label || "Untitled";
	};
	/** Context's Linked panel: the doc the project was started from (with the passage), what it mentions, what mentions it. Kept while `followLinked()` runs. */
	linked = $state.raw<EntityLinked | null>(null);
	/** Reads and follows `linked` for the project on screen; what an `$effect` returns stops it. */
	followLinked(): (() => void) | undefined {
		const wsId = this.session.workspace?.id;
		const container = this.container;
		if (!wsId || !container) return;
		const titleOf = (key: string): string | undefined => {
			const [kind, ...rest] = key.split(":");
			const ref = rest.join(":");
			if (kind === "doc") return this.session.sheets?.library.docs.find((doc) => doc.id === ref)?.title || "Untitled";
			if (kind === "project") return this.linkedTitle({ kind: "project", id: ref });
			return undefined;
		};
		const state = new EntityLinked(wsId, `project:${container.id}`, { label: () => this.container?.title ?? container.title, titles: titleOf, toast: (text) => this.session.toast(text, "error") });
		this.linked = state;
		const stop = state.start();
		return () => {
			stop();
			if (this.linked === state) this.linked = null;
		};
	}
	linkedHref = (item: LinkedItemRef): string | null => {
		const sheets = this.session.sheets;
		if (item.kind === "project") {
			const found = this.containers.items.find((other) => other.id === item.id);
			return found ? this.session.containerHref(found.slug) : null;
		}
		if (item.kind === "research") return tabHref(this.base, item.id);
		if (item.kind === "prototype") return prototypeHref(this.base, sheets?.homeOfPrototype(item.id) ?? null, item.id);
		if (item.kind === "doc") return libraryHref(this.base, sheets?.homeOfDoc(item.id) ?? null, { doc: item.id });
		return null;
	};
	readonly docItems = $derived.by(() => {
		const items = this.linkedItems.filter((item) => item.kind === "doc");
		const own = this.container?.sourceDocId;
		return own && !items.some((item) => item.id === own) ? [{ kind: "doc" as const, id: own }, ...items] : items;
	});
	/** The doc the project was started from, when it is not among its links: Context lists it with the docs. */
	readonly sourceDocExtra = $derived.by(() => {
		const own = this.container?.sourceDocId;
		return own && !this.linkedItems.some((item) => item.kind === "doc" && item.id === own) ? own : null;
	});
	readonly sheetItems = $derived.by(() => {
		const id = this.container?.sourceSheetId;
		const sheet = id ? this.session.sheets?.byId(id) : null;
		return sheet ? [{ id: sheet.id ?? id!, title: placeName(sheet), href: tabHref(this.base, sheet.id) }] : [];
	});

	// ── Made by this project ──────────────────────────────────────────
	/** The monitors the project's agent made that are not merged yet: one list per workspace and project while it opens. */
	outputs = $state.raw<ProjectOutputs | null>(null);
	// By value: the workspace and the project are read again whenever anything about them changes (a sync, the agent's
	// state), and a list made anew for that would go back to "Loading" and forget what was unticked.
	readonly #outputsKey = $derived(this.openable && this.session.workspace && this.container ? `${this.session.workspace.id}\n${this.container.id}` : null);
	readonly outputCount = $derived(this.outputs?.outputs.length ?? 0);
	prototypeCount = $state(0);
	readonly madeCount = $derived(this.outputCount + this.prototypeCount);
	readonly madeWords = $derived([this.outputCount ? plural(this.outputCount, "monitor") : "", this.prototypeCount ? plural(this.prototypeCount, "prototype") : ""].filter(Boolean).join(", "));

	// ── Edits made here to blocks linked from a board ─────────────────
	readonly localEdits = $derived(this.view?.localEdits ?? []);
	readonly syncing = $derived(!!this.container && (this.containers.isBusy(this.container.id, "sync") || this.containers.isBusy(this.container.id, "discard")));
	async syncEdits() {
		const container = this.container;
		if (!container || this.localEdits.length === 0) return;
		const count = this.localEdits.length;
		let clashed: { id: string; path: string }[] = [];
		if (await this.containers.syncBack(container.id, this.localEdits.map((block) => block.id), (conflicts) => (clashed = conflicts))) {
			if (clashed.length) this.session.conflictsArrived(clashed);
			else this.session.toast(`Synced ${count} block(s) to the workspace canvas`);
		} else this.session.toast(this.containers.error ?? "The edits could not be synced.", "error");
	}
	async discardEdits() {
		const container = this.container;
		if (!container || this.localEdits.length === 0) return;
		if (await this.containers.discardEdits(container.id, this.localEdits.map((block) => block.id))) this.session.toast("Local edits discarded");
		else this.session.toast(this.containers.error ?? "The edits could not be discarded.", "error");
	}

	// ── Apps ──────────────────────────────────────────────────────────
	apps = $state.raw<AppsView | null>(null);
	/**
	 * What the apps state belongs to, as a string: the container object is replaced on every update (the agent at
	 * work, progress, git), and an effect that read it would build a new, unloaded state each time, so the App tab's
	 * badge and panel blinked.
	 */
	readonly #appsKey = $derived(this.container ? `${this.container.workspaceId}/${this.container.id}` : null);
	readonly previews = $derived(this.container && this.started && this.container.repos.every((repo) => repo.checkedOut !== false) ? projectPreviews(this.container.id) : null);
	/** What the Context tab holds. Linked docs are counted with the links; the project's own source doc is listed there too. */
	readonly contextCount = $derived(this.attachedCount + this.outputCount + (this.sourceDocExtra ? 1 : 0));
	/** The one badge on the Apps tab: Live, Partial, Offline or Failed; null when nothing can run on this branch. */
	readonly appsBadge = $derived(this.apps?.loaded ? appsStatus(this.apps.apps, { previews: this.previews?.published.length ?? 0, blocked: this.apps.blocked, offline: this.offline }) : null);
	readonly publishHrefs = $derived({
		runners: `/${page.params.org}/runners${this.session.workspace?.runner ? `?runner=${this.session.workspace.runner.id}&runner-tab=hosting` : ""}`,
		apps: this.hrefFor("apps"),
	});

	// ── Files ─────────────────────────────────────────────────────────
	readonly roots = $derived.by((): RootChoice[] => {
		const container = this.container;
		if (!container) return [];
		return [
			{ value: "", label: "Project files", hint: `~/${container.slug}`, root: { scope: "container", container: container.slug } },
			...container.repos.filter((repo) => !repo.worktreeRemoved).map((repo) => ({ value: repo.slug, label: repo.slug, hint: repo.mode === "readonly" ? "read-only" : repo.branch, readonly: repo.mode === "readonly", root: { scope: "worktree", container: container.slug, repo: repo.slug } as CodeRoot })),
		];
	});
	readonly root = $derived(this.roots.find((choice) => choice.value === (page.url.searchParams.get("root") ?? "")) ?? this.roots[0] ?? null);
	/** The Files tab's root in the editor: one per root, made while the tab shows. */
	readonly #benchKey = $derived(this.tab === "files" && this.root ? `${this.container?.workspaceId ?? ""}\n${rootKey(this.root.root)}` : null);
	readonly bench = $derived.by(() => {
		if (!this.#benchKey) return null;
		return untrack(() => {
			const root = this.root!.root;
			const session = this.session;
			return new WorkbenchState({ workspaceId: this.container?.workspaceId ?? "", root, initialPath: root.scope === "container" ? "spec.md" : null, toast: (text, tone) => session.toast(text, tone), conflicted: (path) => session.files.conflicted(root, path) });
		});
	});
	readonly readOnlyReason = $derived(this.viewer ? "You have view access to this workspace." : this.offline ? "The computer is offline. Files can be edited again when it is back." : this.root?.readonly ? READ_ONLY_CHECKOUT : undefined);
	#navigations = $state(0);
	readonly wantedFile = $derived.by(() => {
		void this.#navigations;
		return fileTarget(page.url.searchParams);
	});
	dirty = $state(false);
	pending = $state.raw<{ href: string } | null>(null);
	#confirmed = false;
	leave = () => {
		const next = this.pending;
		this.pending = null;
		if (!next) return;
		this.#confirmed = true;
		void goto(next.href).finally(() => (this.#confirmed = false));
	};
	goRoot = (value: string) => void goto(this.hrefFor("files", value));
	openFile = (path: string | null | undefined, repo?: string) => goto(`${this.hrefFor("files", repo)}${path ? `&path=${encodeURIComponent(path)}` : ""}`);

	// ── Review digest ─────────────────────────────────────────────────
	readonly reviewing = $derived(this.container?.status === "done");
	readonly ladder = $derived(this.container ? gitLadder(this.container.repos, this.container.status === "done" && !agentAtWork(this.container)) : []);
	readonly reviewTab = $derived<ReviewTab>(REVIEW_TABS.includes(page.url.searchParams.get("review") as ReviewTab) ? (page.url.searchParams.get("review") as ReviewTab) : "brief");
	reviewHref = (next: ReviewTab) => `${this.hrefFor("changes")}&review=${next}`;
	readonly digestShown = $derived(page.url.searchParams.has("review"));
	readonly reviewId = $derived(this.reviewing && digestOptIn.enabled && this.container && this.worktrees.length > 0 ? this.container.id : null);
	readonly review = $derived(this.reviewId ? new ReviewDigestState(this.reviewId) : null);
	readonly reviewHead = $derived(this.worktrees.map((repo) => `${repo.slug}:${repo.commits}/${repo.dirty}`).join("|"));
	readonly digestOn = $derived(digestOptIn.enabled);
	turnDigest = (on: boolean) => digestOptIn.set(on);
	askedChips = $state<AskChip[]>([]);
	askAbout = (change: ReviewChange | null) => {
		const current = this.review?.state;
		if (!current?.digest) return;
		const pr = current.repos.find((r) => r.slug === current.repo)?.prNumber;
		const chip: AskChip = change ? { id: `review:${change.id}`, label: `<> ${change.symbol?.name ?? change.paths[0]}`, change: { repo: current.repo, changeId: change.id, headSha: current.digest.headSha } } : { id: "review:pr", label: pr ? `#${pr}` : "This pull request" };
		if (!this.askedChips.some((c) => c.id === chip.id)) this.askedChips = [...this.askedChips, chip];
		this.showChat();
	};
	removeChip = (id: string) => (this.askedChips = this.askedChips.filter((c) => c.id !== id));

	// ── Report and pictures ───────────────────────────────────────────
	readonly projectFiles = $derived(this.started && this.session.workspace ? chatFilesOf(this.session.workspace.id, this.slug) : null);
	readonly screenshots = $derived(this.projectFiles ? projectScreenshots(this.projectFiles.paths) : []);
	srcOf = (path: string) => (this.container ? this.session.fileUrl(path, this.container.slug) : "");
	shotHref = (path: string) => (this.container ? fileHref(this.base, this.container.slug, { root: "", path }) : "");
	readonly lightbox = new LightboxState();
	showScreenshots = () => {
		const images: ViewerImage[] = this.screenshots.map((path) => ({ src: this.srcOf(path), name: path.split("/").pop() ?? path, path }));
		if (images.length) this.lightbox.show(images, 0);
	};

	// ── What opens in place ───────────────────────────────────────────
	#paneDeps = { session: () => this.session, base: () => this.base, here: () => this.slug, go: (href: string) => void goto(href) };
	readonly workPane = new PaneStack(this.#paneDeps);
	readonly chatPane = new PaneStack(this.#paneDeps);
	/** A file named in the spec or attached: over the work, at the file. */
	peekFile = (path: string | null | undefined, repo?: string) => void (path ? this.workPane.openHref(`${this.hrefFor("files", repo)}&path=${encodeURIComponent(path)}`) : this.openFile(path, repo));

	// ── The project menu ──────────────────────────────────────────────
	menuAnchor = $state<HTMLElement | null>(null);
	shotAnchor = $state<HTMLElement | null>(null);
	renaming = $state(false);
	depthDraft = $state<string | null>(null);
	async rename(title: string) {
		const container = this.container;
		if (container && !(await this.containers.rename(container.id, title))) this.session.toast(this.containers.error ?? "The project could not be renamed.", "error");
	}
	async saveDepth(id: string, value: string) {
		const ok = await this.containers.setVerificationDepth(id, value ? (value as "quick" | "standard" | "thorough") : null);
		if (ok) this.depthDraft = null;
		else this.session.toast(this.containers.error ?? "The verification depth could not be saved.", "error");
	}

	// ── Crew ──────────────────────────────────────────────────────────
	/** The Crew tab: the rules as this project has them, and what runs. */
	// ── Comments on the diff ──────────────────────────────────────────
	#diffReview: DiffReview | null = null;
	/** The Changes tab's comments on diff lines, for the project on screen. */
	get diffReview(): DiffReview | null {
		const container = this.container;
		if (!container) return null;
		if (this.#diffReview?.containerId !== container.id) {
			const slug = container.slug;
			this.#diffReview = new DiffReview({
				workspaceId: container.workspaceId,
				container: { id: container.id, slug },
				agent: () => this.agentLabel,
				ask: (text, threadIds) => this.session.askProject(slug, text, [], { commentThreads: threadIds }),
				toast: (text, tone) => this.session.toast(text, tone),
				members: () => this.view?.canvas.members ?? [],
				me: () => this.session.user.id,
			});
		}
		return this.#diffReview;
	}

	/** The Mods tab's switches: each mod on or off for the project shown. */
	readonly modSwitches = $derived(this.container ? new ProjectModSwitches(this.container.workspaceId, this.container.id) : null);

	#crew: CrewState | null = null;
	get crew(): CrewState {
		return (this.#crew ??= new CrewState({ workspaceId: this.session.workspace!.id, containerId: () => this.container?.id ?? null, toast: (text, tone) => this.session.toast(text, tone) }));
	}
	/** Steer from the Crew tab: the thread's chat is shown, its composer ready. */
	showThread(chatId: string): void {
		const container = this.container;
		if (!container) return;
		this.session.chats.tabs(container.id).select(chatId);
		this.showChat();
	}

	// ── What it does while the page is there ──────────────────────────
	/** Call while the route's component starts. */
	start(): void {
		const { session, shell } = this;
		$effect(() => this.sources?.use());
		// Not in the list (yet, or any more): ask for it by name. The list may simply not have loaded.
		$effect(() => {
			const wanted = this.slug;
			if (this.container || this.closed) return;
			untrack(() => {
				this.lookupError = null;
				this.containers.fetchBySlug(wanted).then(
					(found) => {
						if (!found && this.slug === wanted) this.gone = wanted;
					},
					(err) => {
						if (this.slug === wanted) this.lookupError = errorText(err);
					},
				);
			});
		});
		$effect(() => {
			const view = this.slug;
			untrack(() => shell.setView(view));
		});
		const scope = () => ({ id: this.container?.id ?? null, chat: this.container?.chatId ?? null, title: this.container?.title ?? "" });
		$effect(() => {
			const { id, chat, title } = scope();
			untrack(() => shell.setChatScope(id && chat ? { containerId: id, chatId: chat, title } : null));
		});
		$effect(() => () => shell.setChatScope(null));
		$effect(() => {
			void this.viewer;
			const wanted = this.slug;
			if (!this.openable) return;
			const created = untrack(() => new ContainerView(session, wanted));
			this.view = created;
			const release = untrack(() => session.bindCanvas({ select: (ids) => created.canvas.select(ids), titleOf: (block) => created.canvas.titleOf(block), block: (id) => created.canvas.byId.get(id), blocks: () => created.canvas.blocks, addNote: () => void created.canvas.addNote() }));
			return () => {
				release();
				created.destroy();
				this.view = null;
			};
		});
		// What was opened over this project's panes is of this project.
		$effect(() => {
			void this.slug;
			untrack(() => (this.workPane.clear(), this.chatPane.clear()));
		});
		// An address from before these tabs leads to where that is now.
		$effect(() => {
			const to = projectRedirect(page.url.searchParams);
			if (to && page.url.searchParams.get("tab") === "terminal") untrack(() => this.session.openTerminal());
			if (to) untrack(() => void goto(`${this.hrefFor(to.tab)}${page.url.hash}`, { replace: true }));
		});
		// The review digest lives on Changes.
		$effect(() => {
			const wanted = page.url.searchParams.get("review");
			if (!wanted || this.tab === "changes") return;
			untrack(() => void goto(`${this.hrefFor("changes")}&review=${encodeURIComponent(wanted)}`, { replace: true }));
		});
		// The address names a section (`#context`): its tab shows, and it is brought into view.
		$effect(() => {
			const wanted = projectSectionOf(page.url.hash);
			if (!wanted || !this.container) return;
			if (this.tab !== sectionTab(wanted)) {
				untrack(() => void goto(`${this.hrefFor(sectionTab(wanted))}#${wanted}`, { replace: true }));
				return;
			}
			void tick().then(() => document.getElementById(wanted)?.scrollIntoView({ block: "start" }));
		});
		// Apps: one state per project; it follows the project's and the workspace's realtime channels while the tab is not there to.
		$effect(() => {
			if (!this.#appsKey) return;
			const target = untrack(() => this.container);
			if (!target) return;
			this.apps = untrack(() => new AppsView({ containerId: target.id, workspaceId: target.workspaceId, toast: (text, tone) => session.toast(text, tone), ask: () => askToSetUpApps(session, { project: { slug: target.slug, title: target.title } }) }));
			return () => (this.apps = null);
		});
		$effect(() => {
			if (this.tab !== "apps" && this.apps) return this.apps.start();
		});
		$effect(() => this.previews?.follow());
		$effect(() => {
			const key = this.#outputsKey;
			if (!key) return;
			const [ws, id] = key.split("\n") as [string, string];
			const created = untrack(() => new ProjectOutputs(ws, id));
			this.outputs = created;
			return () => {
				created.destroy();
				if (this.outputs === created) this.outputs = null;
			};
		});
		// A navigation that would drop unsaved edits in the open file asks first.
		afterNavigate(() => void (this.#navigations += 1));
		beforeNavigate((navigation) => {
			if (!this.dirty || this.#confirmed) return;
			if (navigation.willUnload) return navigation.cancel();
			if (!navigation.to) return;
			navigation.cancel();
			this.pending = { href: navigation.to.url.pathname + navigation.to.url.search };
		});
		// Review digest.
		$effect(() => {
			const current = this.review;
			void this.reviewHead;
			if (current) untrack(() => void current.load());
		});
		$effect(() => {
			const current = this.review;
			return () => current?.dispose();
		});
		$effect(() => {
			const changes = this.askedChips.flatMap((c) => (c.change ? [{ repo: c.change.repo, changeId: c.change.changeId }] : []));
			untrack(() => (session.chatReviewChanges = changes));
			return () => untrack(() => (session.chatReviewChanges = []));
		});
		$effect(() => this.projectFiles?.use());
		// Crew when its tab shows.
		$effect(() => {
			if (this.tab === "crew" && this.container?.id) untrack(() => void this.crew.load());
		});
		// Who runs now, read again as the chat moves on.
		$effect(() => {
			if (this.tab !== "crew" || !this.container?.id) return;
			const chat = this.session.chat;
			void chat?.messages.length;
			void chat?.status;
			const id = chat?.id ?? null;
			untrack(() => void this.crew.loadRunning(id).catch(() => {}));
		});
	}

	/** Attaches files picked from the device. */
	attachFiles = (files: File[]) => {
		const container = this.container;
		if (container) void this.attachments.attach(container, files);
	};
}

;
