<script lang="ts">
	import { scrollBehavior } from "#lib/motion.ts";
	/*
	 * One project, as one page with its chat beside it (`PageWithChat`).
	 * While its spec is written or waits for a review (`creating` or `draft`, flow `spec`) the page is the spec: the
	 * request, the spec in the block editor, "Context N" as a tab of the chat, and "Start work" at its foot.
	 * Once started it is the project page: a header with its name, where it is (Spec, Work, Review, Merged) and the next
	 * step (`SpecActions`, the page's one primary button), then its tabs (`?tab=…`, `ProjectTabs`): Overview (the cards
	 * Spec, Progress, Criteria, App, Changes and Git, under the report once the work is done), Plan (the steps and the
	 * criteria), Changes (Git and the review digest), Files, Apps (with the box's ports) and Context (what it was given,
	 * its repositories, what it made). The spec opens over any tab (`?open=spec`). A spec page links to Files, Git and
	 * Apps as views of their own, in one row with Home and Ports (the terminal is in the footer). A finished project shows its sections read-only (`ClosedProject`).
	 */
	import { tick, untrack } from "svelte";
	import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { Block } from "@yard/shared/canvas";
	import { Avatar, Banner, Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, Icon, IconButton, ListSection, Menu, MenuDivider, MenuItem, Modal, PageCard, PaperPane, ProjectRow, Select, Skeleton, SpecPanel, Spinner, StageTracker, Status, Tag, type SelectOption } from "@yard/shared/ui";
	import AppCard from "#lib/container/AppCard.svelte";
	import ChangesCard from "#lib/container/ChangesCard.svelte";
	import CriteriaCard from "#lib/container/CriteriaCard.svelte";
	import ProgressCard from "#lib/container/ProgressCard.svelte";
	import { ProjectAttachments } from "#lib/container/project-attachments.svelte.ts";
	import { ProjectChanges } from "#lib/container/project-changes.svelte.ts";
	import ReportCard from "#lib/container/ReportCard.svelte";
	import ScreenshotsCard from "#lib/container/ScreenshotsCard.svelte";
	import { projectScreenshots } from "#lib/container/project-screenshots.ts";
	import { chatFilesOf, fileHref } from "#lib/chat/file-links.svelte.ts";
	import ReviewSection, { REVIEW_TABS, type ReviewTab } from "#lib/review/ReviewSection.svelte";
	import { digestOptIn } from "#lib/review/digest-optin.svelte.ts";
	import { ReviewDigestState } from "#lib/review/review-digest.svelte.ts";
	import type { ReviewChange } from "@yard/shared/contract";
	import PageWithChat from "#lib/workspace/PageWithChat.svelte";
	import { blockIcon } from "#lib/canvas/list-rows.ts";
	import { agentAtWork } from "#lib/state/containers.svelte.ts";
	import ClosedProject from "#lib/container/ClosedProject.svelte";
	import ProjectProgress from "#lib/container/ProjectProgress.svelte";
	import ProjectTabs from "#lib/container/ProjectTabs.svelte";
	import PlanTab from "#lib/container/PlanTab.svelte";
	import ChangesTab from "#lib/container/ChangesTab.svelte";
	import { projectPlan } from "#lib/container/progress.ts";
	import ContextPickerDialog from "#lib/workspace/ContextPickerDialog.svelte";
	import type { ContextRef } from "#lib/workspace/context-ref.ts";
	import SpecActions from "#lib/container/SpecActions.svelte";
	import { BLOCK_KIND, gitLadder, isMade, linkedItemsOf, linkedLine, type LinkedItemRef, pinnedLine, PROJECT_STAGES, projectStage, specOutline, startedLine, worktreeLine, worktreesCount } from "#lib/container/project-page.ts";
	import { projectStatus } from "#lib/workspace/project-groups.ts";
	import { baseName } from "#lib/container/git-ladder.ts";
	import ExpandOverlay from "#lib/canvas/ExpandOverlay.svelte";
	import { displayUrl } from "#lib/canvas/canvas.svelte.ts";
	import ProjectOutputs from "#lib/monitors/ProjectOutputs.svelte";
	import ProjectPrototypes from "#lib/canvas/ProjectPrototypes.svelte";
	import { placeName, tabName } from "#lib/state/sheets.svelte.ts";
	import { tabHref } from "#lib/workspace/places.ts";
	import { libraryHref } from "#lib/library/screen.svelte.ts";
	import { prototypeHref } from "#lib/workspace/nav-items.svelte.ts";
	import AppsPanel from "#lib/apps/AppsPanel.svelte";
	import PortsPanel from "#lib/container/PortsPanel.svelte";
	import { projectPreviews } from "#lib/container/previews.svelte.ts";
	import { AppsView } from "#lib/apps/apps.svelte.ts";
	import { askToSetUpApps } from "#lib/apps/setup.ts";
	import FileWorkbench from "#lib/code/FileWorkbench.svelte";
	import GitView from "#lib/code/GitView.svelte";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { READ_ONLY_CHECKOUT } from "#lib/files/files.svelte.ts";
	import { takeDialogBody } from "#lib/files/take-blocks.ts";
	import { fileTarget, rootKey, type CodeRoot } from "#lib/code/roots.ts";
	import ScreenshotPopover from "#lib/container/ScreenshotPopover.svelte";
	import SpecPane from "#lib/container/SpecPane.svelte";
	import { ContainerView } from "#lib/container/view.svelte.ts";
	import { errorText } from "#lib/state/nav.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { useShell } from "#lib/workspace/shell.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { projectPageHref, projectRedirect, projectSectionOf, projectViewHref, projectViewOf, sectionTab, type ProjectSectionId, type ProjectViewId } from "#lib/workspace/views.svelte.ts";
	import ViewRow from "#lib/workspace/ViewRow.svelte";
	import { relativeTime } from "#lib/workspace/time.ts";

	const session = useSession();
	const shell = useShell();

	const slug = $derived(page.params.container ?? "");
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const containers = $derived(session.containerState!);
	const container = $derived(containers.bySlug(slug));
	/** The project is finished: its worktrees and box are gone, it is listed under Done, readable, and it can be reopened. */
	const closed = $derived(container ? null : containers.closedBySlug(slug));
	const canEdit = $derived(session.canEdit);

	// ── Repositories the project can still get ────────────────────────
	const sources = $derived(container ? sourcesOf(container.workspaceId) : null);
	$effect(() => sources?.use());
	const addable = $derived(
		container && sources ? sources.repos.filter((mounted) => mounted.status !== "error" && !container.repos.some((repo) => repo.repoId === mounted.repo.id)).map((mounted) => ({ repoId: mounted.repo.id, fullName: mounted.repo.fullName })) : [],
	);
	let attaching = $state<string | null>(null);

	async function attachRepo(repoId: string, mode: "worktree" | "readonly") {
		if (!container || attaching) return;
		attaching = repoId;
		const ok = await containers.attachRepos(container.id, [{ repoId, mode }]);
		attaching = null;
		if (ok) session.toast(mode === "worktree" ? "Worktree ready" : "Repository added, read-only");
		else session.toast(containers.error ?? "The repository could not be added.", "error");
	}
	/** The button "Add a repository" hangs its menu from, while it is open. */
	let repoAnchor = $state<HTMLElement | null>(null);

	// ── Finding the project ───────────────────────────────────────────
	/** The slug that was looked up and does not exist. */
	let gone = $state<string | null>(null);
	let lookupError = $state<string | null>(null);

	// Not in the list (yet, or any more): ask for it by name. The list may simply not have loaded.
	// A project that someone closes while it is open here leaves the list and turns up among the closed ones.
	$effect(() => {
		const wanted = slug;
		if (container || closed) return;
		untrack(() => {
			lookupError = null;
			containers.fetchBySlug(wanted).then(
				(found) => {
					if (!found && slug === wanted) gone = wanted;
				},
				(err) => {
					if (slug === wanted) lookupError = errorText(err);
				},
			);
		});
	});
	const missing = $derived(!container && !closed && gone === slug);

	// ── Presence and chat scope ─────────────────────────────────────────
	$effect(() => {
		const view = slug;
		untrack(() => shell.setView(view));
	});

	type ChatScope = { containerId: string; chatId: string; title: string } | null;
	// The chat owner adds this to the shell; until then there is nothing to tell.
	const setChatScope = (scope: ChatScope) => (shell as { setChatScope?: (scope: ChatScope) => void }).setChatScope?.(scope);
	const scopeId = $derived(container?.id ?? null);
	const scopeChat = $derived(container?.chatId ?? null);
	const scopeTitle = $derived(container?.title ?? "");
	$effect(() => {
		const scope = scopeId && scopeChat ? { containerId: scopeId, chatId: scopeChat, title: scopeTitle } : null;
		untrack(() => setChatScope(scope));
	});
	$effect(() => () => setChatScope(null));

	// ── The project's document ────────────────────────────────────────
	// The server decides at subscription time whether a document accepts edits from this person.
	const viewer = $derived(session.workspace?.role === "viewer");
	// While the runner is still building the project its directory is not there to open; the agent starting means it is.
	const openable = $derived(!!container && (container.status !== "creating" || container.agentState === "running" || container.agentState === "awaiting_input"));
	let view = $state.raw<ContainerView | null>(null);

	$effect(() => {
		void viewer;
		const wanted = slug;
		if (!openable) return;
		const created = untrack(() => new ContainerView(session, wanted));
		view = created;
		const release = untrack(() => session.bindCanvas({ select: (ids) => created.canvas.select(ids), titleOf: (block) => created.canvas.titleOf(block), block: (id) => created.canvas.byId.get(id), blocks: () => created.canvas.blocks, addNote: () => void created.canvas.addNote(), addTree: () => void created.canvas.addTree() }));
		return () => {
			release();
			created.destroy();
			view = null;
		};
	});

	// ── Context: blocks picked from a board ───────────────────────────
	let picking = $state(false);
	const linking = $derived(!!container && !!containers.isBusy(container.id, "link"));
	/** The picker's blocks, linked tab by tab: a project names a block by its id and the tab it is on. */
	async function linkPicked(refs: ContextRef[]) {
		if (!container || refs.length === 0) return;
		const tabs = new Map<string | null, string[]>();
		for (const ref of refs) tabs.set(ref.sheetId, [...(tabs.get(ref.sheetId) ?? []), ref.id]);
		let added = 0;
		for (const [sheetId, ids] of tabs) {
			if (await containers.link(container.id, ids, sheetId)) added += ids.length;
			else session.toast(containers.error ?? "The blocks could not be added.", "error");
		}
		if (added === 0) return;
		picking = false;
		session.toast(added === 1 ? "Added 1 block to the project" : `Added ${added} blocks to the project`);
	}
	async function unlinkBlock(blockId: string) {
		if (!container) return;
		if (!(await containers.unlink(container.id, blockId))) session.toast(containers.error ?? "The block could not be removed from the project.", "error");
	}
	// ── The address: the tab of the page (a spec page: one of the views its menu links to) ──
	const prNumbers = $derived(container?.repos.filter((repo) => repo.pr).map((repo) => `#${repo.pr!.number}`).join(" ") || undefined);
	// Apps only this project has (not promoted): said on the link, so it shows from every view.
	const onlyHere = $derived(container?.projectApps ? "Only here" : undefined);
	const tab = $derived(projectViewOf(page.url.searchParams));
	const hrefFor = (next: ProjectViewId, root?: string) => projectViewHref(base, slug, next, root);
	const pageHref = $derived(projectPageHref(base, slug));

	// ── Which page: the spec to review, or the started project ─────────
	/** The spec is being written or waits for its review: the page is the spec, with its chat. */
	const specPage = $derived(!!container && container.flow === "spec" && (container.status === "creating" || container.status === "draft"));
	/** Anything else is the project page. */
	const started = $derived(!!container && !specPage);
	// On the spec page the context is a tab of the chat column: an address that names it (`#context`) shows that tab,
	// and an opened spec (`?open=`) means nothing there, so it is dropped before it could open over the started project.
	$effect(() => {
		if (!specPage || (tab !== "overview" && tab !== "context")) return;
		const wanted = tab === "context" ? "context" : projectSectionOf(page.url.hash);
		const open = page.url.searchParams.get("open") === "spec";
		untrack(() => {
			if (wanted === "context" || wanted === "worktrees") {
				session.chatPinTab = "context";
				if (session.layout && session.layout.chat === "minimised") session.layout.setChat("open");
			}
			if (open) void goto(`${pageHref}${page.url.hash}`, { replace: true, reset: false });
		});
	});
	// An address from before the page had tabs (`?tab=spec|progress|canvas|git|ports|page`) leads to where that is now.
	$effect(() => {
		const to = projectRedirect(page.url.searchParams);
		if (to) untrack(() => void goto(`${to.open ? projectPageHref(base, slug, { open: to.open }) : hrefFor(to.tab)}${page.url.hash}`, { replace: true }));
	});

	// The review digest lives on the Changes tab: an address that asks for it (`?review=…`) on another tab goes there.
	$effect(() => {
		const wanted = page.url.searchParams.get("review");
		if (!wanted || !started || tab === "changes") return;
		untrack(() => void goto(`${hrefFor("changes")}&review=${encodeURIComponent(wanted)}`, { replace: true }));
	});

	// ── Sections ────────────────────────────────────────────────────────
	let folded = $state.raw<ReadonlySet<ProjectSectionId>>(new Set());
	// ── Linked: what the project was started with ─────────────────────
	let linkedFolded = $state(false);
	const LINKED_ICON = { doc: "file-text", prototype: "monitor", file: "file", project: "layers", research: "search" } as const;
	const LINKED_KIND = { doc: "Doc", prototype: "Prototype", file: "File", project: "Project", research: "Research" } as const;
	function linkedTitle(item: LinkedItemRef): string {
		if (item.kind === "project") {
			const found = containers.items.find((other) => other.id === item.id);
			return found ? found.title || found.slug : (item.label ?? "Project");
		}
		if (item.kind === "file") return item.label || item.id.split("/").pop() || item.id;
		return item.label || "Untitled";
	}
	/** Where an item opens; null while it cannot be told (a file). */
	function linkedHref(item: LinkedItemRef): string | null {
		const sheets = session.sheets;
		if (item.kind === "project") {
			const found = containers.items.find((other) => other.id === item.id);
			return found ? session.containerHref(found.slug) : null;
		}
		if (item.kind === "research") return tabHref(base, item.id);
		if (item.kind === "prototype") return prototypeHref(base, sheets?.homeOfPrototype(item.id) ?? null, item.id);
		if (item.kind === "doc") return libraryHref(base, sheets?.homeOfDoc(item.id) ?? null, { doc: item.id });
		return null;
	}

	function fold(id: ProjectSectionId, on = !folded.has(id)) {
		const next = new Set(folded);
		if (on) next.add(id);
		else next.delete(id);
		folded = next;
	}
	// The address names a section (`#context`): its tab shows, and it is unfolded and brought into view.
	$effect(() => {
		const wanted = projectSectionOf(page.url.hash);
		if (!wanted || !started || !container) return;
		if (tab !== sectionTab(wanted)) {
			const query = new URLSearchParams(page.url.searchParams.toString());
			if (sectionTab(wanted) === "overview") query.delete("tab");
			else query.set("tab", sectionTab(wanted));
			const text = query.toString();
			untrack(() => void goto(`${page.url.pathname}${text ? `?${text}` : ""}#${wanted}`, { replace: true }));
			return;
		}
		untrack(() => fold(wanted, false));
		void tick().then(() => document.getElementById(wanted)?.scrollIntoView({ block: "start", behavior: scrollBehavior() }));
	});

	// ── The opened spec ─────────────────────────────────────────────────
	/** `?open=spec`: the whole spec over the page; `?open=plan`: the same, at the plan under its text. */
	const specOpen = $derived.by((): "spec" | "plan" | null => {
		const wanted = page.url.searchParams.get("open");
		// A spec that waits for its review is the page itself: there is nothing to open over it.
		return started && (wanted === "spec" || wanted === "plan") ? wanted : null;
	});
	/** The address of the tab that shows, with the spec opened over it (or put away: `null`). */
	function withOpen(at: "spec" | "plan" | null): string {
		const query = new URLSearchParams(page.url.searchParams.toString());
		if (at) query.set("open", at);
		else query.delete("open");
		const text = query.toString();
		return `${page.url.pathname}${text ? `?${text}` : ""}`;
	}
	const openSpec = () => void goto(withOpen("spec"), { reset: false });
	const closeSpec = () => void goto(withOpen(null), { reset: false });
	/** "Plan and criteria", "Show more steps": the Plan tab. */
	const openPlan = () => void goto(hrefFor("plan"));
	$effect(() => {
		if (specOpen !== "plan") return;
		void tick().then(() => document.querySelector("[data-spec-panel] [data-project-progress]")?.scrollIntoView({ block: "start" }));
	});
	/** The width of the page's column: a wide one shows the opened spec beside the sections, any other gives it the whole page. */
	let pageWidth = $state(0);
	const SPEC_WIDTH = 760;
	const specBeside = $derived(pageWidth >= SPEC_WIDTH + 480);

	// ── Apps ────────────────────────────────────────────────────────────
	// One state per project while its Apps tab shows; it follows the project's and the workspace's realtime channels.
	// The project page lists them too (its App card), so the state is also kept there.
	const appsTarget = $derived((tab === "apps" || started) && container ? { id: container.id, workspaceId: container.workspaceId, slug: container.slug, title: container.title } : null);
	const appsKey = $derived(appsTarget ? `${appsTarget.workspaceId}/${appsTarget.id}` : null);
	let apps = $state.raw<AppsView | null>(null);
	$effect(() => {
		void appsKey;
		const target = untrack(() => appsTarget);
		if (!target) return;
		apps = untrack(() => new AppsView({ containerId: target.id, workspaceId: target.workspaceId, toast: (text, tone) => session.toast(text, tone), ask: () => askToSetUpApps(session, { project: { slug: target.slug, title: target.title } }) }));
		return () => (apps = null);
	});
	// The Apps tab follows the project by itself (`AppsPanel`); on the other tabs nothing else does, and the tab bar counts the running ones.
	$effect(() => {
		if (started && tab !== "apps" && apps) return apps.start();
	});
	/** The apps that were started (running, sleeping, stopped or failed): what the App card lists. */
	const startedApps = $derived(apps?.apps.filter((app) => app.instance) ?? []);
	const runningApps = $derived(startedApps.filter((app) => app.instance?.state === "running").length);
	/** Ports of the box published on the hosting runner: reachable like apps, so the Apps tab counts them too. */
	const previewsHere = $derived(started && container ? projectPreviews(container.id) : null);
	$effect(() => {
		if (previewsHere) return previewsHere.follow();
	});
	const publishedPorts = $derived(previewsHere?.published.length ?? 0);
	/** Where the publish dialog sends someone: the runner's hosting settings, and this project's apps. */
	const publishHrefs = $derived({
		runners: `/${page.params.org}/runners${session.workspace?.runner ? `?runner=${session.workspace.runner.id}&runner-tab=hosting` : ""}`,
		apps: hrefFor("apps"),
	});

	// ── Edits made here to blocks linked from a board ────────────────────
	const localEdits = $derived(view?.localEdits ?? []);
	const syncing = $derived(!!container && (containers.isBusy(container.id, "sync") || containers.isBusy(container.id, "discard")));

	async function syncEdits() {
		if (!container || localEdits.length === 0) return;
		const count = localEdits.length;
		let clashed: { id: string; path: string }[] = [];
		if (await containers.syncBack(container.id, localEdits.map((block) => block.id), (conflicts) => (clashed = conflicts))) {
			if (clashed.length) session.conflictsArrived(clashed);
			else session.toast(`Synced ${count} block(s) to the workspace canvas`);
		}
		else session.toast(containers.error ?? "The edits could not be synced.", "error");
	}

	async function discardEdits() {
		if (!container || localEdits.length === 0) return;
		if (await containers.discardEdits(container.id, localEdits.map((block) => block.id))) session.toast("Local edits discarded");
		else session.toast(containers.error ?? "The edits could not be discarded.", "error");
	}

	async function rename(title: string) {
		if (!container) return;
		if (!(await containers.rename(container.id, title))) session.toast(containers.error ?? "The project could not be renamed.", "error");
	}

	/** The button the project's menu hangs from, while it is open. */
	let menuAnchor = $state<HTMLElement | null>(null);
	/** The same button, while the screenshot form hangs from it. */
	let shotAnchor = $state<HTMLElement | null>(null);
	// ── The header: the project's name, its status word, and the views it links to ──
	const status = $derived(container ? projectStatus(container) : null);
	let titleInput = $state<HTMLInputElement | null>(null);
	$effect(() => {
		if (renaming) titleInput?.select();
	});

	/** The Git view, with the worktree `repo` brought into view when one is meant. */
	async function showGit(repo?: string) {
		await goto(hrefFor("changes"));
		if (!repo) return;
		await tick();
		document.querySelector(`[data-worktree="${CSS.escape(repo)}"]`)?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
	}
	/** "Rename" in the project menu: the caret goes into the title. */
	let renaming = $state(false);
	/** The project's verification depth being picked (its own, or "" for the workspace's). */
	let depthDraft = $state<string | null>(null);
	async function saveDepth(id: string, value: string) {
		const ok = await containers.setVerificationDepth(id, value ? (value as "quick" | "standard" | "thorough") : null);
		if (ok) depthDraft = null;
		else session.toast(containers.error ?? "The verification depth could not be saved.", "error");
	}

	// ── Files ───────────────────────────────────────────────────────────
	interface RootChoice extends SelectOption {
		root: CodeRoot;
		/** A read-only checkout: it can be read here, and made writable on the project's page. */
		readonly?: boolean;
	}
	const roots = $derived<RootChoice[]>(
		container
			? [
					{ value: "", label: "Project files", hint: `~/${container.slug}`, root: { scope: "container", container: container.slug } },
					...container.repos
						.filter((repo) => !repo.worktreeRemoved)
						.map((repo) => ({ value: repo.slug, label: repo.slug, hint: repo.mode === "readonly" ? "read-only" : repo.branch, readonly: repo.mode === "readonly", root: { scope: "worktree", container: container.slug, repo: repo.slug } as CodeRoot })),
				]
			: [],
	);
	const root = $derived(roots.find((choice) => choice.value === (page.url.searchParams.get("root") ?? "")) ?? roots[0] ?? null);
	const readOnlyReason = $derived(session.workspace?.role === "viewer" ? "You have view access to this workspace." : !session.runnerOnline ? "The runner is offline. Files can be edited again when it is back." : root?.readonly ? READ_ONLY_CHECKOUT : undefined);
	// A file the address asks for (`&path=…&line=…`, what a file name in the chat links to). Following the
	// same link again is a navigation too: it opens the file again after another was picked in the tree.
	let navigations = $state(0);
	afterNavigate(() => void (navigations += 1));
	const wantedFile = $derived.by(() => {
		void navigations;
		return fileTarget(page.url.searchParams);
	});

	let dirty = $state(false);
	/** Something that would drop unsaved edits in the open file, waiting for the person to confirm. */
	let pending = $state.raw<{ href: string } | null>(null);
	let confirmed = false;

	beforeNavigate((navigation) => {
		if (!dirty || confirmed) return;
		if (navigation.willUnload) return navigation.cancel();
		if (!navigation.to) return;
		navigation.cancel();
		pending = { href: navigation.to.url.pathname + navigation.to.url.search };
	});

	function leave() {
		const next = pending;
		pending = null;
		if (!next) return;
		confirmed = true;
		void goto(next.href).finally(() => (confirmed = false));
	}

	const toast = (text: string, tone?: "default" | "error") => session.toast(text, tone);

	// ── The Spec section ────────────────────────────────────────────────
	const synced = $derived(!!view && view.canvas.sync === "synced");
	/** The spec's text right now (the stored copy while the runner is away); empty until it has been read. */
	const specText = $derived(view && (synced || view.snapshot) ? view.specMarkdown : "");
	const outline = $derived(specOutline(specText));
	// The open document knows which to-dos are ticked right now; the server's numbers are the fallback until it is read.
	const criteria = $derived(view && synced && view.criteria && view.criteria.total > 0 ? view.criteria : (container?.criteria ?? { done: 0, total: 0 }));
	const specLoading = $derived(!!container && container.status !== "creating" && !specText && (!view || (view.canvas.sync !== "synced" && view.canvas.sync !== "unavailable")));
	const specError = $derived(view?.canvas.sync === "unavailable" && !specText ? `spec.md cannot be opened right now${session.runnerOnline ? "." : ": the runner is offline."}` : null);
	/** The document the project was made from: the spec block it started from is there. */
	const source = $derived.by(() => {
		const sheets = session.sheets;
		if (!container || !sheets) return null;
		// Made from a spec block or from a canvas: that one. Else the document of the first block it links (the workspace's own has no id to remember).
		const place = container.specBlockId || container.sourceSheetId ? undefined : container.links.length ? session.pinnedIndex.placeOf(container.links[0]!) : undefined;
		if (!container.specBlockId && !container.sourceSheetId && !place) return null;
		const sheet = place ? place.sheet : sheets.byId(container.sourceSheetId);
		if (!sheet) return null;
		return { sheetId: sheet.id, place: placeName(sheet), label: `From ${placeName(sheet)}` };
	});
	/** "From the canvas Context": it opens, on the spec block the project was made from. */
	function openSource() {
		if (!container || !source) return;
		if (container.specBlockId) session.showOnCanvasLater(container.specBlockId);
		void goto(tabHref(base, source.sheetId));
	}

	// ── The Worktrees section ───────────────────────────────────────────
	const repos = $derived(container?.repos.filter((repo) => !repo.worktreeRemoved) ?? []);

	// ── The Context section ─────────────────────────────────────────────
	/** The blocks of the project's document that are its context: what it was given, not what it made. */
	const contextBlocks = $derived((view?.canvas.topLevel ?? []).filter((block) => block.type !== "setup" && block.type !== "container" && block.type !== "chatlog" && block.type !== "mirror" && !(isMade(block.type) && !block.origin)));
	/** The ones that came from Pinned when the project was made: listed under one row, each of them can be left out. */
	const pinnedBlocks = $derived(contextBlocks.filter((block) => block.pinned));
	/** The others. A repository is listed under Worktrees. */
	const linkedBlocks = $derived(contextBlocks.filter((block) => !block.pinned && block.type !== "repo"));
	const excluded = $derived(new Set(view?.excludedPins ?? []));
	const leftOut = $derived(pinnedBlocks.filter((block) => excluded.has(block.id)).length);
	const linkedIds = $derived(new Set(container?.links ?? []));
	let pinnedOpen = $state(false);
	const titleOf = (block: Block) => view?.canvas.titleOf(block) || "Untitled";
	/** "In the canvas Context": where the block a row stands for is in the workspace. */
	function placeOf(block: Block): string {
		const place = session.pinnedIndex.placeOf(block.origin ?? block.id);
		if (!place) return block.origin ? "" : "Made in this project";
		return `In ${placeName(place.sheet)}`;
	}
	/** What else a row says: a link's host, an excerpt's repository, or who added it and when. */
	function detailOf(block: Block): string {
		if (block.type === "link") return displayUrl(block.url);
		if (block.type === "code" && block.repo) return `From ${block.repo}`;
		if (block.type === "file" || block.type === "image") return block.file;
		return [block.by, block.createdAt ? relativeTime(block.createdAt) : ""].filter(Boolean).join(", ");
	}
	/** Under a row's title: where the block is from, then what else is known of it. */
	const rowSub = (block: Block) => [placeOf(block), detailOf(block)].filter(Boolean).join(", ");
	/** A row was opened (or a reference to the block was pressed in the spec): the block's own window, a note's editor, over the page. */
	const openBlock = (block: Block) => view?.canvas.expand(block.id);
	function setExcluded(block: Block, on: boolean) {
		if (!view?.setExcluded(block.id, on)) session.toast("That cannot be changed right now: the project's document is not available.", "error");
	}

	// ── Made by this project ────────────────────────────────────────────
	/** Monitors the project's agent made that are not merged into the workspace yet. */
	let outputCount = $state(0);
	/** Prototypes the project's agent made (not the ones linked from the workspace: those are context). */
	let prototypeCount = $state(0);
	const madeCount = $derived(outputCount + prototypeCount);
	const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

	// ── The spec page ───────────────────────────────────────────────────
	const specStatus = $derived(!status ? null : status.kind === "creating" ? { label: "Writing spec", tone: "info" as const } : status.kind === "draft" ? { label: "Spec to review", tone: "warn" as const } : { label: status.label, tone: status.tone });
	/** "Planned by the agent 2m ago. Saved.": only what is known. A spec that came from the workspace's spec block was not planned by the agent. */
	const savedLine = $derived.by(() => {
		if (!container || container.status !== "draft") return "";
		const planned = container.specBlockId || container.unstarted ? "" : `Planned by the agent ${relativeTime(container.updatedAt)}.`;
		const sync = view?.canvas.sync;
		const saved = sync === "synced" ? (view?.canvas.readOnly ? "" : "Saved.") : sync === "unavailable" ? "Changes cannot be saved right now." : "";
		return [planned, saved].filter(Boolean).join(" ");
	});
	/** The spec's page has no tabs: its menu links to the views. */
	const menuHasViews = $derived(specPage);
	const LINK = "min-h-6 border-none bg-transparent p-0 text-small text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11";
	const mine = $derived(!!container?.createdBy && container.createdBy.id === session.user.id);
	/** A long request is cut to a few lines until it is asked for. */
	let requestOpen = $state(false);

	// ── The project page ────────────────────────────────────────────────
	const stage = $derived(container ? projectStage(container) : 0);
	/** Where the project's blocks are from: the document it was made from, else the one of the first block it links. */
	const startPlace = $derived(source?.place);
	const startedText = $derived(container ? startedLine({ by: container.createdBy?.name, blocks: container.links.length || undefined, place: startPlace, when: relativeTime(container.createdAt) }) : "");
	/** The chat column's head says what the project's agent is at. */
	const chatStatus = $derived(status ? { label: status.label, tone: status.tone } : undefined);
	/** Two columns of cards where the page's own column has the room (the chat is beside it), one below that. */
	const TWO_COLUMNS = 720;
	/** A narrow window (the chat lies over the page) gets one column whatever the page's width. */
	const twoColumns = $derived(pageWidth >= TWO_COLUMNS && !viewport.narrow);
	/** The height of the page's scrolling column: Files and Apps fill it under the sticky tabs. */
	let scrollerHeight = $state(0);
	/** The tab bar's height (`ProjectTabs`: 44px links and a 1px line). */
	const TABS_HEIGHT = 45;
	const fillTab = $derived(tab === "files" || (tab === "apps" && !viewport.phone));
	const fillHeight = $derived(Math.max(420, scrollerHeight - TABS_HEIGHT));
	/** What each tab counts after its name: the plan and the open criteria, the changed files, the running apps, the context. */
	const tabCounts = $derived.by(() => {
		if (!container) return {};
		const plan = projectPlan(container);
		const skipped = container.criteria.skipped.length;
		const open = Math.max(0, criteria.total - criteria.done - skipped);
		const files = changes.files?.length ?? 0;
		return {
			plan: { text: [plan ? `${plan.done}/${plan.total}` : "", !open && skipped ? `${skipped} skipped` : ""].filter(Boolean).join(" · "), warn: open ? `${open} open` : undefined },
			changes: { text: [files ? `${files} ${files === 1 ? "file" : "files"}` : "", prNumbers ?? ""].filter(Boolean).join(" · ") },
			apps: { text: [runningApps ? `${runningApps} running` : "", publishedPorts ? `${publishedPorts} published` : ""].filter(Boolean).join(" · ") || (onlyHere ?? "") },
			context: { text: String(contextTotal) },
		};
	});

	// ── Skipping one acceptance criterion ───────────────────────────────
	async function skipCriterion(text: string, reason: string): Promise<boolean> {
		if (!container) return false;
		const ok = await containers.skipCriterion(container.id, text, reason);
		if (ok) session.toast("Criterion skipped");
		else session.toast(containers.error ?? "The criterion could not be skipped.", "error");
		return ok;
	}
	async function restoreCriterion(text: string) {
		if (!container) return;
		if (await containers.restoreCriterion(container.id, text)) session.toast("Criterion restored");
		else session.toast(containers.error ?? "The criterion could not be restored.", "error");
	}
	const worktrees = $derived(repos.filter((repo) => repo.mode === "worktree"));
	/** A done project is reviewed: its Git card and its changes come up beside the report. */
	const reviewing = $derived(container?.status === "done");
	const ladder = $derived(container ? gitLadder(container.repos, container.status === "done" && !agentAtWork(container)) : []);

	// The files the worktrees changed, read again whenever a worktree's numbers move (a commit, an edit by the agent).
	const changes = $derived.by(() => {
		void slug;
		return new ProjectChanges();
	});
	const changesKey = $derived(container && started && session.runnerOnline && container.status !== "creating" ? worktrees.map((repo) => `${repo.slug}@${repo.base}:${repo.commits}/${repo.dirty}/${repo.additions}/${repo.deletions}`).join("|") : null);
	$effect(() => {
		if (changesKey === null) return;
		const target = changes;
		untrack(() => {
			// A worktree with nothing changed is not asked: right after a project is made its worktree may not be there yet.
			if (container) void target.load(container.workspaceId, container.slug, worktrees.filter((repo) => repo.commits > 0 || repo.dirty > 0 || repo.additions > 0 || repo.deletions > 0).map((repo) => ({ slug: repo.slug, base: repo.base })));
		});
	});

	// ── The review of a done project: its digest, the tab in the URL (`?review=brief|structure|diff`) ──
	const reviewTab = $derived<ReviewTab>(REVIEW_TABS.includes(page.url.searchParams.get("review") as ReviewTab) ? (page.url.searchParams.get("review") as ReviewTab) : "brief");
	const reviewHref = (next: ReviewTab) => `${hrefFor("changes")}&review=${next}`;
	/** The Changes tab shows the review digest (`?review=…`) instead of Git. */
	const digestShown = $derived(page.url.searchParams.has("review"));
	/** One state per project in review: keyed on its id, not on every update of the project row. */
	const reviewId = $derived(reviewing && digestOptIn.enabled && container && worktrees.length > 0 ? container.id : null);
	const review = $derived(reviewId ? new ReviewDigestState(reviewId) : null);
	/** A head that moved (a commit after the review started) asks for the digest again. */
	const reviewHead = $derived(worktrees.map((repo) => `${repo.slug}:${repo.commits}/${repo.dirty}`).join("|"));
	$effect(() => {
		const current = review;
		void reviewHead;
		if (!current) return;
		untrack(() => void current.load());
	});
	$effect(() => {
		const current = review;
		return () => current?.dispose();
	});

	// "Ask about this": a change (or the whole pull request) as a chip in the Agent composer; the change goes with the next message.
	type AskChip = { id: string; label: string; change?: { repo: string; changeId: string; headSha: string } };
	let asked = $state<AskChip[]>([]);
	function askAbout(change: ReviewChange | null) {
		const current = review?.state;
		if (!current?.digest) return;
		const pr = current.repos.find((r) => r.slug === current.repo)?.prNumber;
		const chip: AskChip = change ? { id: `review:${change.id}`, label: `<> ${change.symbol?.name ?? change.paths[0]}`, change: { repo: current.repo, changeId: change.id, headSha: current.digest.headSha } } : { id: "review:pr", label: pr ? `#${pr}` : "This pull request" };
		if (!asked.some((c) => c.id === chip.id)) asked = [...asked, chip];
		session.layout?.setChat("open");
	}
	$effect(() => {
		const changes = asked.flatMap((c) => (c.change ? [{ repo: c.change.repo, changeId: c.change.changeId }] : []));
		untrack(() => (session.chatReviewChanges = changes));
		return () => untrack(() => (session.chatReviewChanges = []));
	});

	// ── Files attached to the project ───────────────────────────────────
	const attachments = new ProjectAttachments({ toast: (text, tone) => session.toast(text, tone), refresh: (id) => containers.refresh(id) });
	let fileInput = $state<HTMLInputElement | null>(null);
	const attached = $derived(container?.attachments ?? []);
	// The pictures under Screenshots, from the project's own files, kept fresh while the page is open.
	const projectFiles = $derived(started && session.workspace ? chatFilesOf(session.workspace.id, slug) : null);
	$effect(() => projectFiles?.use());
	const screenshots = $derived(projectFiles ? projectScreenshots(projectFiles.paths) : []);
	/** How many things the agent is given: the blocks that are not left out, and the attached files. Before the document is read, the links the project knows of. */
	const contextTotal = $derived((view ? linkedBlocks.length + pinnedBlocks.length - leftOut : (container?.links.length ?? 0)) + attached.length);
</script>

<svelte:head><title>{container ? `${container.title}, ` : closed ? `${closed.title}, ` : ""}{session.workspace?.name ?? "Workspace"}, Yard</title></svelte:head>

<svelte:window
	onkeydown={(event) => {
		// Esc puts the opened spec away, unless something over it (a menu, a dialog, the editor's own popup) took the key.
		if (event.key === "Escape" && specOpen && !event.defaultPrevented && !document.querySelector("[role='dialog'][aria-modal='true'], [role='menu']")) closeSpec();
	}}
/>

<!-- What every form of the header shares: the name being renamed, the links to the views, the project's menu. -->
{#snippet nameField(klass: string)}
	{#if container}
		<input
			bind:this={titleInput}
			class={["min-w-0 flex-1 rounded-control border border-focus bg-surface px-2 text-fg outline-none!", klass]}
			aria-label="Project name"
			value={container.title}
			onkeydown={(event) => {
				if (event.key === "Enter") (renaming = false), void rename(event.currentTarget.value.trim() || container.title);
				if (event.key === "Escape") renaming = false;
			}}
			onblur={() => (renaming = false)}
		/>
	{/if}
{/snippet}

{#snippet viewLinks()}
	{#if container && !viewport.phone}
		{@const NAV = "inline-flex h-9 flex-none items-center gap-1.5 rounded-control border-none bg-transparent px-2.5 text-small font-medium text-fg no-underline hover:bg-surface-hover aria-[current=page]:bg-surface-active"}
		<!-- Home (the spec's page) and the views, as one row. The terminal is in the footer. -->
		<nav aria-label="Project views" class="flex flex-none items-center gap-1" data-project-links>
			<a href={pageHref} class={NAV} data-view-tab="page" data-project-back><Icon name="home" size={16} class="text-fg-muted" />Home</a>
			<a href={hrefFor("files")} class={NAV} aria-current={tab === "files" ? "page" : undefined} data-view-tab="files"><Icon name="folder" size={16} class="text-fg-muted" />Files</a>
			<a href={hrefFor("changes")} class={NAV} aria-current={tab === "changes" ? "page" : undefined} data-view-tab="git"><Icon name="branch" size={16} class="text-fg-muted" />Git{#if prNumbers}<span class="font-normal text-fg-muted">{prNumbers}</span>{/if}</a>
			<a href={hrefFor("apps")} class={NAV} aria-current={tab === "apps" ? "page" : undefined} data-view-tab="apps"><Icon name="server" size={16} class="text-fg-muted" />Apps{#if onlyHere}<span class="font-normal text-fg-muted">{onlyHere}</span>{/if}</a>
			<a href={`${hrefFor("apps")}#ports`} class={NAV} data-view-tab="ports"><Icon name="globe" size={16} class="text-fg-muted" />Ports</a>
		</nav>
	{/if}
{/snippet}

{#snippet moreButton()}
	<!-- The spec's page has no row of links: its menu holds them, so it is there for everyone. -->
	{#if canEdit || viewport.phone || menuHasViews}<span class="flex flex-none"><IconButton label="More" variant="outline" size={viewport.phone ? 44 : 32} onclick={(event) => (menuAnchor = menuAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="dots" size={20} /></IconButton></span>{/if}
{/snippet}

<!-- The header of a spec page's view (Files, Git, Apps): the project's name, its status word, and the views it links to. -->
{#snippet header()}
	{#if container && status}
		<header class="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-bg px-4 py-2 md:min-h-14 md:px-6" data-project-header data-no-clip="project header">
			<div class="flex min-w-0 items-center gap-2 max-sm:basis-full sm:shrink">
				{#if renaming}
					{@render nameField("h-10 text-h3 font-bold")}
				{:else}
					<h1 class="m-0 min-w-0 truncate text-h3 font-bold" title={container.title} data-project-title>{container.title}</h1>
				{/if}
				<Tag>Project</Tag>
			</div>
			<span class="flex flex-none" title={container.agentState === "error" ? (container.error ?? undefined) : undefined} data-status-pill={status.kind}><Status label={status.label} tone={status.tone} /></span>
			<span class="flex-1"></span>
			{@render viewLinks()}
			{@render moreButton()}
		</header>
	{/if}
{/snippet}

<!-- The spec's page: where it is ("Projects / name"), that it waits for a review, and whether what is typed is saved. -->
{#snippet specHead()}
	{#if container && status && specStatus}
		<header class="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-bg px-4 py-2 md:min-h-14 md:px-6" data-project-header data-no-clip="project header">
			<nav aria-label="Breadcrumb" class="flex min-w-0 items-center gap-3 max-sm:basis-full">
				<a href={`${base}/projects`} class="inline-flex flex-none items-center text-body text-fg-muted no-underline hover:underline max-sm:min-h-11" data-project-crumb>Work</a>
				<span class="flex-none text-fg-muted" aria-hidden="true">/</span>
				{#if renaming}
					{@render nameField("h-9 text-body font-semibold")}
				{:else}
					<h1 class="m-0 min-w-0 truncate text-body font-semibold" title={container.title} data-project-title>{container.title}</h1>
				{/if}
			</nav>
			<span class="flex flex-none" title={container.agentState === "error" ? (container.error ?? undefined) : undefined} data-status-pill={status.kind}><Status label={specStatus.label} tone={specStatus.tone} /></span>
			<span class="flex-1"></span>
			{#if savedLine}<span class="min-w-0 text-small text-fg-muted" data-spec-saved>{savedLine}</span>{/if}
			{@render moreButton()}
		</header>
	{/if}
{/snippet}

<!-- The project page's head: the name, one status, how it started, the spec to open, and the project's menu. -->
{#snippet projectHead()}
	{#if container && status}
		<header class="flex min-w-0 flex-col gap-1" data-project-header>
			<div class="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-2 max-sm:flex-nowrap">
				<div class="flex min-w-0 flex-1 basis-[280px] flex-wrap items-center gap-x-3 gap-y-1 max-sm:basis-auto">
					{#if renaming}
						{@render nameField("h-11 text-h2 font-bold")}
					{:else}
						<h1 class="m-0 min-w-0 text-h1 font-bold [overflow-wrap:anywhere] max-sm:text-h2" data-project-title>{container.title}</h1>
					{/if}
					{#if !viewport.phone}<span class="flex flex-none" title={container.agentState === "error" ? (container.error ?? undefined) : undefined} data-status-pill={status.kind}><Status label={status.label} tone={status.tone} /></span>{/if}
				</div>
				<div class="flex flex-none items-center gap-2 pt-1">
					{#if container.status !== "creating"}
						{#if viewport.phone}
							<IconButton label="Open the spec" variant="outline" size={44} onclick={() => openSpec()}><Icon name="file-text" size={20} /></IconButton>
						{:else}
							<Button variant="secondary" size="sm" onclick={() => openSpec()}><Icon name="file-text" size={16} />Open the spec</Button>
						{/if}
					{/if}
					{@render moreButton()}
				</div>
			</div>
			{#if viewport.phone}<span class="flex flex-none text-small" title={container.agentState === "error" ? (container.error ?? undefined) : undefined} data-status-pill={status.kind}><Status label={status.label} tone={status.tone} /></span>{/if}
			{#if startedText || source}
				<p class="m-0 text-body text-fg-muted max-sm:text-small" data-project-started>
					{startedText}
					{#if source}<button type="button" class={LINK} data-spec-source onclick={openSource}>Open it</button>{/if}
				</p>
			{/if}
		</header>
	{/if}
{/snippet}

<!-- "Add blocks" and "Attach": at the head of the Context card, and of the spec's Context tab. -->
{#snippet contextActions()}
	{#if container && canEdit}
		{@const HEAD = "inline-flex h-8 flex-none items-center gap-1.5 rounded-control border-none bg-transparent px-2 text-small font-medium text-fg hover:bg-surface-hover disabled:opacity-60 max-sm:h-11"}
		{#if view}<button type="button" class={HEAD} data-context-add onclick={() => (picking = true)}><Icon name="plus" size={16} class="text-fg-muted" />Add blocks</button>{/if}
		{#if container.status !== "creating"}
			<button type="button" class={HEAD} disabled={attachments.uploading > 0 || !session.runnerOnline} title={session.runnerOnline ? undefined : "The runner is offline: files can be attached when it is back."} data-context-attach onclick={() => fileInput?.click()}>
				{#if attachments.uploading > 0}<Spinner size={14} />{:else}<Icon name="paperclip" size={16} class="text-fg-muted" />{/if}Attach
			</button>
		{/if}
	{/if}
{/snippet}

<!-- What the project was given: the linked blocks with where they are from, the pinned ones, the attached files. -->
{#snippet contextBody()}
	{#if container}
		{#if !view}
			<p class="m-0 flex items-center gap-2 px-4 py-3 text-body text-fg-muted" role="status" data-context-state="loading"><Spinner size={14} />Setting up the project: its directory and the blocks it links.</p>
		{:else if view.canvas.sync === "unavailable" && contextBlocks.length === 0}
			<p class="m-0 px-4 py-3 text-body text-fg-muted" data-context-state="error">The project's context cannot be read right now{session.runnerOnline ? "." : ": the runner is offline."}</p>
		{:else if view.canvas.sync !== "synced" && contextBlocks.length === 0}
			<p class="m-0 flex items-center gap-2 px-4 py-3 text-body text-fg-muted" role="status" data-context-state="loading"><Spinner size={14} />Reading what the project links.</p>
		{:else}
			{#if localEdits.length > 0 && canEdit}
				<div class="flex flex-wrap items-center gap-2 bg-warn-bg px-4 py-2 text-small text-fg" data-local-edits={localEdits.length}>
					<span class="min-w-0 flex-1 basis-[200px]">{plural(localEdits.length, "block")} edited here. The workspace still has the text from before.</span>
					<Button variant="secondary" size="sm" disabled={syncing} onclick={() => void discardEdits()}>Discard</Button>
					<Button variant="secondary" size="sm" loading={syncing} onclick={() => void syncEdits()}>Send back</Button>
				</div>
			{/if}
			{#each linkedBlocks as block (block.id)}
				<ProjectRow icon={blockIcon(block.type)} kind={BLOCK_KIND[block.type] ?? "Block"} title={titleOf(block)} mono={block.type === "code" || block.type === "file"} sub={rowSub(block)} onopen={() => openBlock(block)} data={{ "data-context-block": block.id, "data-context-kind": block.type }}>
					{#if block.localEdit}<span class="text-fg-muted">Edited here</span>{/if}
					{#if canEdit && view.canvas.canTake(block)}<span data-context-take><Button variant="ghost" size="sm" onclick={() => view?.canvas.askTake([block.id])}>Take into workspace</Button></span>{/if}
					{#if canEdit && linkedIds.has(block.id)}<span data-context-unlink><IconButton label="Remove {titleOf(block)} from the context" size={viewport.phone ? 44 : 32} variant="bare" onclick={() => void unlinkBlock(block.id)}><Icon name="close" size={16} /></IconButton></span>{/if}
				</ProjectRow>
			{/each}
			{#if pinnedBlocks.length > 0}
				<ProjectRow icon="pin" title="From Pinned" sub={pinnedLine(pinnedBlocks.length, leftOut)} expanded={pinnedOpen} ontoggle={() => (pinnedOpen = !pinnedOpen)} data={{ "data-context-pinned": String(pinnedBlocks.length), "data-context-left-out": String(leftOut) }}>
					{#if canEdit && !pinnedOpen}<button type="button" class={LINK} onclick={() => (pinnedOpen = true)}>Choose</button>{/if}
				</ProjectRow>
				{#if pinnedOpen}
					{#each pinnedBlocks as block (block.id)}
						{@const out = excluded.has(block.id)}
						<ProjectRow depth={1} icon={blockIcon(block.type)} kind={BLOCK_KIND[block.type] ?? "Block"} title={titleOf(block)} mono={block.type === "code" || block.type === "file" || block.type === "repo"} muted={out} sub={out ? "Left out of this project" : placeOf(block) || undefined} data={{ "data-context-pin": block.id, "data-excluded": out ? "true" : "false" }}>
							{#if canEdit}<Button variant="ghost" size="sm" onclick={() => setExcluded(block, !out)}>{out ? "Include" : "Leave out"}</Button>{/if}
						</ProjectRow>
					{/each}
				{/if}
			{/if}
		{/if}
		{#each attached as file (file.id)}
			<ProjectRow icon="file" title={file.name} sub={`Attached${file.attachedBy ? ` by ${file.attachedBy.name}` : ""}, ${relativeTime(file.attachedAt)}`} onopen={() => void goto(`${hrefFor("files")}&path=${encodeURIComponent(file.path)}`)} data={{ "data-context-attachment": file.id }}>
				{#if canEdit}<span data-context-detach><IconButton label="Remove {file.name} from the context" size={viewport.phone ? 44 : 32} variant="bare" disabled={attachments.removing !== null} onclick={() => void attachments.remove(container.id, file.id)}><Icon name="close" size={16} /></IconButton></span>{/if}
			</ProjectRow>
		{/each}
		{#if attachments.uploading > 0}
			<p class="m-0 flex items-center gap-2 px-4 py-2 text-small text-fg-muted" role="status" data-context-state="attaching"><Spinner size={14} />Attaching {plural(attachments.uploading, "file")}.</p>
		{/if}
		{#if view && (view.canvas.sync === "synced" || contextBlocks.length > 0) && contextBlocks.filter((block) => block.pinned || block.type !== "repo").length === 0 && attached.length === 0}
			<p class="m-0 px-4 py-3 text-body text-fg-muted" data-context-state="empty">Nothing is linked. {canEdit ? "Add blocks, or attach a file." : "The agent works from the spec alone."}</p>
		{/if}
	{/if}
{/snippet}

{#snippet addRepoButton()}
	{#if container && canEdit && container.status !== "creating"}
		<button type="button" class="flex min-h-9 flex-none items-center gap-1.5 rounded-control border-none bg-transparent px-2 text-small font-medium text-fg hover:bg-surface-hover disabled:opacity-60 max-sm:min-h-11" aria-haspopup="menu" aria-expanded={!!repoAnchor} disabled={!!attaching} data-add-repo onclick={(event) => (repoAnchor = repoAnchor ? null : event.currentTarget)}>
			{#if attaching && !repos.some((repo) => repo.repoId === attaching)}<Spinner size={14} />{/if}Add a repository
		</button>
	{/if}
{/snippet}

<!-- `narrow`: in the chat's column, where a row has no room for texts at its right. -->
{#snippet worktreeRows(narrow: boolean)}
	{#if container}
		{#each repos as repo (repo.slug)}
			{@const line = worktreeLine(repo)}
			{@const meta = [line.changes, repo.mode === "worktree" && !line.pr ? "No pull request" : ""].filter(Boolean)}
			<ProjectRow icon={repo.mode === "readonly" ? "lock" : "branch"} title={repo.fullName} mono sub={narrow ? [line.sub, ...meta].join(", ") : line.sub} subMono={line.subMono && !narrow} meta={narrow ? [] : meta} data={{ "data-worktree-row": repo.slug, "data-worktree-mode": repo.mode }}>
				{#if line.state}<Status label={line.state.label} tone={line.state.tone} />{/if}
				{#if line.pr}<a href={line.pr.url} target="_blank" rel="noopener noreferrer" class="inline-flex min-h-6 items-center gap-1 text-accent-text underline underline-offset-2 max-sm:min-h-11" data-worktree-pr={repo.pr?.state}>#{line.pr.number}, {line.pr.label.toLowerCase()}</a>{/if}
				{#if repo.mode === "readonly"}
					{#if canEdit}<Button variant="secondary" size="sm" loading={attaching === repo.repoId} disabled={!!attaching || !session.runnerOnline} onclick={() => void attachRepo(repo.repoId, "worktree")}>Make writable</Button>{:else}<Tag>Read-only</Tag>{/if}
				{:else}
					<button type="button" class={LINK} data-worktree-git onclick={() => void showGit(repo.slug)}>Git</button>
				{/if}
			</ProjectRow>
		{:else}
			{#if container.status === "creating" && !openable}
				<p class="m-0 flex items-center gap-2 px-4 py-3 text-body text-fg-muted" role="status" data-worktrees-state="loading"><Spinner size={14} />Setting up the worktrees.</p>
			{:else}
				<p class="m-0 px-4 py-3 text-body text-fg-muted" data-worktrees-state="empty">No repository is attached: the agent works in this project's own files.{canEdit ? " Add one to give it code to read or change." : ""}</p>
			{/if}
		{/each}
	{/if}
{/snippet}

<!-- The spec's "Context N" tab, beside its chat: what the agent is given, and the repositories it will work in. -->
{#snippet contextTab()}
	{#if container}
		<div class="flex min-w-0 flex-col pb-4" data-spec-context-tab>
			<div id="context" class="flex min-w-0 flex-col" data-project-section="context" data-project-context>
				<div class="flex min-h-11 flex-wrap items-center gap-1 px-2 py-1">{@render contextActions()}</div>
				{@render contextBody()}
				<p class="m-0 px-4 py-2 text-small text-fg-muted">The agent reads what you add at its next step.</p>
			</div>
			<div id="worktrees" class="flex min-w-0 flex-col border-t border-line" data-project-section="worktrees">
				<div class="flex min-h-11 items-center gap-2 py-1 pl-4 pr-2"><h3 class="m-0 min-w-0 flex-1 text-body font-bold">Repositories</h3>{@render addRepoButton()}</div>
				{@render worktreeRows(true)}
			</div>
		</div>
	{/if}
{/snippet}

{#snippet worktreesSection()}
	{#if container}
		<PageCard title="Repositories" id="worktrees" flush data={{ "data-project-section": "worktrees", "data-project-card": "repositories", "data-worktrees": worktreesCount(repos) }}>
			{#snippet aside()}{@render addRepoButton()}{/snippet}
			{@render worktreeRows(false)}
		</PageCard>
	{/if}
{/snippet}

<!-- What the project was linked to when started: docs, prototypes, files, other projects and research, each opening where it is. -->
{#snippet linkedSection()}
	{#if container}
		{@const items = linkedItemsOf(container)}
		{#if items.length}
			<PageCard title="Linked" id="linked" flush data={{ "data-project-section": "linked", "data-linked": String(items.length) }}>
				{#snippet aside()}{linkedLine(items)}{/snippet}
				{#each items as item (`${item.kind}:${item.id}`)}
					{@const href = linkedHref(item)}
					{@const title = linkedTitle(item)}
					<div class="flex min-h-9 items-center gap-2 px-4 text-small max-sm:min-h-11" data-linked-item={`${item.kind}:${item.id}`}>
						<Icon name={LINKED_ICON[item.kind]} size={14} class="flex-none text-fg-muted" />
						{#if href}<a class="min-w-0 flex-1 truncate text-fg no-underline hover:underline" {href} onclick={(event) => { if (!(event.metaKey || event.ctrlKey || event.shiftKey)) (event.preventDefault(), void goto(href)); }}>{title}</a>{:else}<span class="min-w-0 flex-1 truncate">{title}</span>{/if}
						<span class="flex-none text-fg-muted">{LINKED_KIND[item.kind]}</span>
					</div>
				{/each}
			</PageCard>
		{/if}
	{/if}
{/snippet}

{#snippet madeSection()}
	{#if container && openable}
		<!-- Hidden entirely while the project made nothing. It stays mounted: the list inside reads what there is. -->
		<div class={["min-w-0", madeCount === 0 && "hidden"]} data-made={madeCount}>
			<PageCard title="Made by this project" id="made" flush data={{ "data-project-section": "made" }}>
				{#snippet aside()}{[outputCount ? plural(outputCount, "monitor") : "", prototypeCount ? plural(prototypeCount, "prototype") : ""].filter(Boolean).join(", ")}{/snippet}
				<ProjectOutputs {session} containerId={container.id} oncount={(n) => (outputCount = n)} />
				{#if view}<div class={prototypeCount ? "p-3" : "hidden"}><ProjectPrototypes canvas={view.canvas} oncount={(n) => (prototypeCount = n)} /></div>{/if}
			</PageCard>
		</div>
	{/if}
{/snippet}

<!-- The spec, waiting for its review: the request it was written from, the spec itself, and what starts the work. -->
{#snippet specView()}
	{#if container}
		{@render specHead()}
		<div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-scroll data-project-page data-spec-page={container.status}>
			<div class="px-10 pb-16 pt-6 max-sm:px-4 max-sm:pt-4">
				<div class="mx-auto flex max-w-[72ch] flex-col gap-4 text-reading">
					{#if !session.runnerOnline}
						<Banner tone="amber">The runner is offline. This is the spec as it was last known; nothing can be started or changed until the runner is back.</Banner>
					{/if}
					{#if container.instructions.trim()}
						{@const long = container.instructions.length > 320}
						<div class="flex items-start gap-3 rounded-control border border-line bg-bg-subtle px-3 py-2 text-small" data-spec-request>
							{#if container.createdBy}<span class="mt-0.5 flex flex-none"><Avatar name={container.createdBy.name} size={20} /></span>{/if}
							<div class="flex min-w-0 flex-1 flex-col gap-0.5">
								<span class="text-fg-muted">{mine ? "Your request" : container.createdBy ? `${container.createdBy.name}'s request` : "The request"}, {relativeTime(container.createdAt)}<span class="sm:hidden">, {contextTotal} in context</span></span>
								<span class={["whitespace-pre-wrap text-body text-fg [overflow-wrap:anywhere]", long && !requestOpen && "line-clamp-3"]} data-spec-request-text>{container.instructions.trim()}</span>
								{#if long}<button type="button" class={[LINK, "self-start"]} aria-expanded={requestOpen} onclick={() => (requestOpen = !requestOpen)}>{requestOpen ? "Show less" : "Show all of it"}</button>{/if}
							</div>
							<span class="flex-none self-center whitespace-nowrap text-fg-muted max-sm:hidden" data-spec-request-context>{contextTotal} in context</span>
						</div>
					{/if}
					<div id="spec" class="min-w-0" data-project-section="spec">
						<SpecPane {session} {view} {container} onfile={(path, repo) => goto(`${hrefFor("files", repo)}${path ? `&path=${encodeURIComponent(path)}` : ""}`)} />
					</div>
					<!-- An address that asks for the plan (`?open=plan`) gets it under the spec: before the work starts it says there is none yet. -->
					{#if page.url.searchParams.get("open") === "plan" || tab === "plan"}<div class="text-body"><ProjectProgress {container} onanswer={() => session.layout?.setChat("open")} /></div>{/if}
				</div>
			</div>
		</div>
		<SpecActions {session} {view} {container} foot ongit={(repo) => void showGit(repo)} />
	{/if}
{/snippet}

{#snippet specCard()}
	{#if container}
		<PageCard title="Spec" id="spec" data={{ "data-project-section": "spec", "data-project-card": "spec" }}>
			{#snippet aside()}
				{#if container.status !== "creating"}<button type="button" class={LINK} data-spec-open onclick={() => openSpec()}>Open the spec</button>{/if}
			{/snippet}
			{#if container.status === "creating"}
				<!-- No spec yet: what the runner and the agent are doing to get there. -->
				<SpecPane {session} {view} {container} />
			{:else}
				{@const direct = container.flow === "direct" && criteria.total === 0 && !outline.goal}
				{@const goal = direct ? container.instructions : outline.goal}
				<div class="flex min-w-0 flex-col gap-3" data-spec-summary aria-busy={specLoading}>
					{#if specLoading}
						<div class="flex flex-col gap-2.5" data-spec-summary-state="loading">{#each [88, 64] as width (width)}<Skeleton width="{width}%" />{/each}</div>
					{:else if specError}
						<p class="m-0 text-body text-fg-muted" data-spec-summary-state="error">{specError}</p>
					{:else if goal}
						<p class="m-0 line-clamp-6 whitespace-pre-line text-body text-fg [overflow-wrap:anywhere]" data-spec-summary-goal>{goal}</p>
					{:else}
						<p class="m-0 text-body text-fg-muted" data-spec-summary-state="empty">{canEdit ? "The spec is empty. Open it and write what should be built." : "The spec is empty."}</p>
					{/if}
				</div>
			{/if}
		</PageCard>
	{/if}
{/snippet}

{#snippet gitCard()}
	{#if container && (worktrees.length > 0 || container.status === "done")}
		<PageCard title="Git" flush data={{ "data-project-card": "git" }}>
			{#snippet aside()}
				{#if worktrees[0]}<span class="min-w-0 max-w-[240px] truncate font-mono text-small text-fg" title={worktrees.map((repo) => `${repo.slug}: ${repo.branch}`).join("\n")} data-git-branch>{worktrees[0].branch}</span>{#if worktrees.length > 1}<span>and {worktrees.length - 1} more</span>{/if}{/if}
			{/snippet}
			{#if ladder.length > 0}
				<ul class="m-0 flex list-none flex-col gap-1 px-4 py-2" data-git-ladder>
					{#each ladder as step (step.id)}
						<li class="flex min-h-11 items-center gap-3" aria-current={step.state === "current" ? "step" : undefined} data-git-step={step.id} data-step-state={step.state}>
							<Icon name={step.state === "done" ? "check-circle" : "circle"} size={18} class="flex-none {step.state === 'done' ? 'text-ok-text' : step.state === 'current' ? 'text-fg' : 'text-fg-muted'}" label={step.state === "done" ? "Done" : step.state === "current" ? "Next" : "Later"} />
							<span class="min-w-0 flex-1">
								<span class={["block text-body", step.state === "current" ? "font-medium text-fg" : step.state === "done" ? "text-fg" : "text-fg-muted"]}>{step.title}</span>
								<span class="block text-small text-fg-muted">{step.sub}</span>
							</span>
						</li>
					{/each}
				</ul>
			{/if}
			<!-- The next step is in the page's header, on every tab: the card shows where Git is. -->
			{#if container.status !== "done" && ladder.length > 0}
				<p class="m-0 px-4 pb-3 text-small text-fg-muted" data-git-waits>These steps open when the work is done.</p>
			{/if}
		</PageCard>
	{/if}
{/snippet}

<!-- The started project: its header with the next step, its tabs, the tab that shows, and its chat beside all of it. -->
{#snippet projectView()}
	{#if container && status}
		<div class="relative flex min-h-0 min-w-0 flex-1 flex-col" bind:clientWidth={pageWidth}>
			<div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden" bind:clientHeight={scrollerHeight} data-scroll data-project-page>
				<!-- Beside the opened spec the page keeps the room left of it, so the next step can still be pressed. -->
				<div class="flex w-full flex-col" style={specOpen && specBeside ? `padding-right:${SPEC_WIDTH}px` : undefined}>
					<div class="mx-auto flex w-full max-w-[1280px] flex-col gap-4 px-6 pb-3 pt-5 max-sm:gap-3 max-sm:px-4 max-sm:pt-4">
						{@render projectHead()}
						<div data-project-stage={PROJECT_STAGES[stage]}><StageTracker variant="bars" stages={[...PROJECT_STAGES]} current={stage} /></div>
						{#if !session.runnerOnline}
							<Banner tone="amber">The runner is offline. This is the project as it was last known; nothing can be started or changed until the runner is back.</Banner>
						{/if}
						<!-- What the agent is at, and what moves the project on: stop, answer, resume, push, merge. On every tab. -->
						<div class="hidden overflow-hidden rounded-panel border border-line bg-surface has-[[data-spec-actions]]:block" data-project-next>
							<SpecActions {session} {view} {container} ongit={(repo) => void showGit(repo)} />
						</div>
					</div>
					<ProjectTabs current={tab} hrefOf={(id) => hrefFor(id)} counts={tabCounts} phone={viewport.phone} />
					<div class={["mx-auto flex w-full min-w-0 max-w-[1280px] flex-col gap-4 px-6 pt-4 max-sm:px-4", fillTab ? "pb-4" : "pb-16"]} style={fillTab ? `height:${fillHeight}px` : undefined} data-project-panel={tab}>
						{#if tab === "plan"}
							{@render planPane()}
						{:else if tab === "changes"}
							{@render changesPane()}
						{:else if tab === "files"}
							{@render filesPane()}
						{:else if tab === "apps"}
							{@render appsPane(fillTab)}
						{:else if tab === "context"}
							{@render contextPane()}
						{:else}
							{@render overviewPane()}
						{/if}
					</div>
				</div>
			</div>
			{#if specOpen}
				{@const side = specBeside}
				<!-- The opened spec: along the right of the page, beside the tab (the whole page where that would be too narrow). -->
				<!-- A block referenced in it opens in a window over the page: the spec stays opened, and the page goes to Context. -->
				<div class={["absolute inset-y-0 right-0 z-30 flex", !side && "left-0"]} style={side ? `width:${SPEC_WIDTH}px` : undefined} data-spec-opened={specOpen}>
					<SpecPanel variant={side ? "side" : "full"} project={{ label: status.label, tone: status.tone }} where={`~/${container.slug}/spec.md`} class="min-w-0 flex-1" onclose={closeSpec}>
						<div class="pl-5"><SpecPane {session} {view} {container} oncanvas={() => void goto(projectPageHref(base, slug, { open: specOpen ?? "spec", section: "context" }), { reset: false })} onfile={(path, repo) => goto(`${hrefFor("files", repo)}${path ? `&path=${encodeURIComponent(path)}` : ""}`)} /></div>
						{#snippet extra()}
							<ProjectProgress {container} onanswer={() => session.layout?.setChat("open")} />
						{/snippet}
					</SpecPanel>
				</div>
			{/if}
		</div>
	{/if}
{/snippet}

<!-- Overview: the report once the work is done and the pictures taken, then a card for what every other tab holds. -->
{#snippet overviewPane()}
	{#if container}
		<ReportCard {session} {container} {base} />
		<ScreenshotsCard paths={screenshots} srcOf={(path) => session.fileUrl(path, container.slug)} hrefOf={(path) => fileHref(base, container.slug, { root: "", path })} />
		<div class={["grid min-w-0 items-start gap-4", twoColumns ? "grid-cols-2" : "grid-cols-1"]} data-project-cards={twoColumns ? "2" : "1"}>
			<div class="flex min-w-0 flex-col gap-4">
				{@render specCard()}
				{#if container.status !== "creating"}<ProgressCard {container} onplan={openPlan} />{/if}
				{#if container.status !== "creating" && criteria.total > 0}<CriteriaCard {container} {criteria} outline={outline.criteria} onspec={openPlan} />{/if}
				{#if startedApps.length > 0}<AppCard apps={startedApps} appsHref={hrefFor("apps")} />{/if}
			</div>
			<div class="flex min-w-0 flex-col gap-4">
				{#if worktrees.length > 0 && container.status !== "creating"}<ChangesCard {container} {changes} gitHref={review ? reviewHref("structure") : hrefFor("changes")} />{/if}
				{@render gitCard()}
			</div>
		</div>
	{/if}
{/snippet}

<!-- Plan: the steps of the plan beside the acceptance criteria, with one filter and search for both. -->
{#snippet planPane()}
	{#if container}
		<PlanTab
			{container}
			{criteria}
			outline={outline.criteria}
			columns={twoColumns}
			phone={viewport.phone}
			canEdit={canEdit && session.runnerOnline}
			busy={containers.isBusy(container.id, "skip") || containers.isBusy(container.id, "restore")}
			onanswer={() => session.layout?.setChat("open")}
			onskip={(text, reason) => skipCriterion(text, reason)}
			onrestore={(text) => void restoreCriterion(text)}
		/>
	{/if}
{/snippet}

<!-- Changes: where Git is, the pull requests, then Git (the commits and the diff) or the review digest. -->
{#snippet changesPane()}
	{#if container}
		<ChangesTab {ladder} repos={container.repos} digest={digestShown} gitHref={hrefFor("changes")} digestHref={reviewHref(reviewTab)} phone={viewport.phone}>
			{#snippet git()}
				{#if !session.runnerOnline}
					<Banner tone="amber">The runner is offline. Worktrees can be read again when it is back.</Banner>
				{:else if container.status === "creating" && !openable}
					<div class="flex items-center gap-[8px] text-small text-fg-muted"><Spinner />Setting up the worktrees…</div>
				{:else}
					<GitView workspaceId={container.workspaceId} container={{ slug: container.slug, title: container.title }} repos={container.repos} readOnly={!canEdit} compact={viewport.phone} {toast} {addable} {attaching} onattach={(repoId, mode) => void attachRepo(repoId, mode)} resolving={session.containerState?.resolving[container.id] ?? null} onresolve={({ repo, files, inProgress }) => session.resolveWithAgent(container.id, repo, files, inProgress, { workspaceId: container.workspaceId, container: container.slug })} />
				{/if}
			{/snippet}
			{#snippet digestView()}
				{#if review}
					<ReviewSection {container} {review} tab={reviewTab} hrefOf={reviewHref} onask={askAbout} onturnoff={() => digestOptIn.set(false)} />
				{:else if !digestOptIn.enabled}
					<section class="flex min-w-0 flex-wrap items-center gap-3 rounded-panel border border-line bg-surface px-4 py-3" aria-label="Review digest" data-review-optin>
						<p class="m-0 min-w-0 flex-1 text-body text-fg-muted">The review digest is off. Turn it on to have the runner read this project by structure, fold what is proven unchanged and order what to read first. The plain diff stays under Git.</p>
						<Button size="sm" onclick={() => digestOptIn.set(true)}>Turn on review digest</Button>
					</section>
				{:else}
					<p class="m-0 rounded-panel border border-line bg-surface px-4 py-3 text-body text-fg-muted" data-review-none>{reviewing ? "The review digest needs a worktree with changes." : "The review digest is written once the work is done."}</p>
				{/if}
			{/snippet}
		</ChangesTab>
	{/if}
{/snippet}

<!-- Files: which files (the project's, or a worktree's), then the workbench. -->
{#snippet filesPane()}
	{#if container}
		<div class="flex min-w-0 flex-none flex-wrap items-center gap-x-3 gap-y-1" data-view-bar>
			<span class="text-small text-fg-muted">Showing</span>
			{#if roots.length > 1}
				<Select size="sm" placeholder="Which files" value={root?.value ?? ""} options={roots} class="w-[280px] max-w-full" onchange={(value) => goto(hrefFor("files", value))} />
			{:else}
				<span class="text-small font-medium text-fg">{root?.label ?? "Project files"}</span>
			{/if}
			{#if worktrees.length > 0}<span class="ml-auto text-small text-fg-muted max-sm:hidden">Files the agent changed are marked A and M</span>{/if}
		</div>
		<div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-panel border border-line">
			{#if root}
				{#key rootKey(root.root)}
					<FileWorkbench workspaceId={container.workspaceId} root={root.root} initialPath={root.root.scope === "container" ? "spec.md" : null} target={wantedFile} readOnly={!canEdit || !!root.readonly} {readOnlyReason} {toast} compact={viewport.phone} ondirtychange={(value) => (dirty = value)} onconflict={(id) => shell.openConflict(id)} />
				{/key}
			{/if}
		</div>
	{/if}
{/snippet}

<!-- Apps: the project's apps, then what listens in its box (the ports). `fill`: both share the height of the page. -->
{#snippet appsPane(fill: boolean)}
	{#if container}
		<div class={["flex min-w-0 flex-col", fill ? "min-h-[320px] flex-[3]" : "min-h-[320px]"]} data-project-apps-panel>
			{#if apps}
				{#key apps}
					<AppsPanel view={apps} repos={container.repos.filter((repo) => !repo.worktreeRemoved).map((repo) => repo.slug)} readOnly={!canEdit} />
				{/key}
			{/if}
		</div>
		<div id="ports" class={["flex min-w-0 flex-col", fill ? "min-h-[200px] flex-[2]" : ""]} data-project-ports-panel>
			{#key container.id}
				<PortsPanel previews={projectPreviews(container.id)} runnerOnline={session.runnerOnline} {publishHrefs} />
			{/key}
		</div>
	{/if}
{/snippet}

<!-- Context: what the project was given and linked, its repositories, and what it made. -->
{#snippet contextPane()}
	{#if container}
		<div class={["grid min-w-0 items-start gap-4", twoColumns ? "grid-cols-2" : "grid-cols-1"]} data-project-context-tab>
			<div class="flex min-w-0 flex-col gap-4">
				<PageCard title="Context" id="context" flush data={{ "data-project-section": "context", "data-project-card": "context", "data-project-context": "" }}>
					{#snippet aside()}{@render contextActions()}{/snippet}
					{@render contextBody()}
					<p class="m-0 px-4 pb-2 pt-1 text-small text-fg-muted">The agent reads what you add at its next step.</p>
				</PageCard>
				{@render linkedSection()}
			</div>
			<div class="flex min-w-0 flex-col gap-4">
				{#if repos.length > 0 || canEdit}{@render worktreesSection()}{/if}
				{@render madeSection()}
			</div>
		</div>
	{/if}
{/snippet}

<input bind:this={fileInput} type="file" multiple class="hidden" aria-label="Attach files to the project" data-context-attach-input onchange={(event) => {
	const files = [...(event.currentTarget.files ?? [])];
	event.currentTarget.value = "";
	if (container) void attachments.attach(container, files);
}} />

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="container" data-container={slug} data-container-status={container?.status} data-container-agent={container?.agentState} data-project-view={tab} data-project-form={container ? (specPage ? (tab === "files" || tab === "changes" || tab === "apps" ? undefined : "spec") : "project") : undefined}>
	{#if container}
		{#if specPage && (tab === "files" || tab === "changes" || tab === "apps")}
			{@render header()}
			<!-- The header links Home and the views; under it, the view's own tools. A phone has no such links: its row leads back first. -->
			{#if viewport.phone || (tab === "files" && roots.length > 1)}
			<ViewRow>
				{#if viewport.phone}
				<a href={pageHref} class="inline-flex h-9 flex-none items-center gap-1.5 rounded-control px-2 text-small font-medium text-fg no-underline hover:bg-surface-hover max-sm:h-11" data-view-tab="page" data-project-back><Icon name="home" size={16} class="text-fg-muted" />Home</a>
				<span class="h-6 w-px flex-none bg-line" aria-hidden="true"></span>
				<span class="flex-none text-small font-semibold text-fg" data-project-view-name>{tab === "files" ? "Files" : tab === "changes" ? "Git" : "Apps"}</span>
				{/if}
				{#if tab === "files" && roots.length > 1}
					<span class="flex min-w-0 items-center gap-2" data-view-bar>
						<span class="text-small text-fg-muted max-sm:hidden">Showing</span>
						<Select size="sm" placeholder="Which files" value={root?.value ?? ""} options={roots} class="w-[220px] max-w-full" onchange={(value) => goto(hrefFor("files", value))} />
					</span>
				{/if}
			</ViewRow>
			{/if}
			<div class="flex min-h-0 min-w-0 flex-1 flex-col">
				{#if tab === "files"}
					{#if root}
						{#key rootKey(root.root)}
							<FileWorkbench workspaceId={container.workspaceId} root={root.root} initialPath={root.root.scope === "container" ? "spec.md" : null} target={wantedFile} readOnly={!canEdit || !!root.readonly} {readOnlyReason} {toast} compact={viewport.phone} ondirtychange={(value) => (dirty = value)} onconflict={(id) => shell.openConflict(id)} />
						{/key}
					{/if}
				{:else if tab === "apps"}
					{@render appsPane(true)}
				{:else}
					<PaperPane flush class="flex-1">
						<div class="flex min-h-0 flex-1 flex-col gap-[12px] overflow-auto px-[16px] py-[14px]">
							{#if !session.runnerOnline}
								<Banner tone="amber">The runner is offline. Worktrees can be read again when it is back.</Banner>
							{:else if container.status === "creating" && !openable}
								<div class="flex items-center gap-[8px] text-small text-fg-muted"><Spinner />Setting up the worktrees…</div>
							{:else}
								<GitView workspaceId={container.workspaceId} container={{ slug: container.slug, title: container.title }} repos={container.repos} readOnly={!canEdit} compact={viewport.phone} {toast} {addable} {attaching} onattach={(repoId, mode) => void attachRepo(repoId, mode)} resolving={session.containerState?.resolving[container.id] ?? null} onresolve={({ repo, files, inProgress }) => session.resolveWithAgent(container.id, repo, files, inProgress, { workspaceId: container.workspaceId, container: container.slug })} />
							{/if}
						</div>
					</PaperPane>
				{/if}
			</div>
		{:else if specPage}
			<!-- The page has its chat as part of it: a column at its right, a sheet on a narrow window. -->
			<PageWithChat {session} placeholder="Say what to change in the spec" contextCount={contextTotal} context={contextTab}>{@render specView()}</PageWithChat>
		{:else}
			<PageWithChat {session} title="Agent" status={chatStatus} chips={asked} onremovechip={(id) => (asked = asked.filter((c) => c.id !== id))} placeholder={asked.length ? "Ask about this change" : container.status === "done" ? "Ask for a change, or about the work" : "Steer the agent, or ask about the work"}>{@render projectView()}</PageWithChat>
		{/if}
	{:else if closed}
		<!-- Finished is a state, not an error: the same sections, read-only, from the archive, and one button brings it back. -->
		{#key closed.id}<ClosedProject {session} container={closed} {base} />{/key}
	{:else if missing}
		<div class="grid h-full place-items-center p-[24px]">
			<div class="flex max-w-[380px] flex-col items-center gap-[12px] text-center" data-container-state="missing">
				<h1 class="m-0 text-h3 font-semibold">Project not found</h1>
				<p class="m-0 text-small text-fg-muted">This project does not exist (it may have been deleted).</p>
				<Button variant="secondary" size="sm" href={base}>Back to the workspace</Button>
			</div>
		</div>
	{:else if lookupError}
		<div class="grid h-full place-items-center p-[24px]">
			<div class="flex max-w-[380px] flex-col items-center gap-[12px] text-center">
				<p class="m-0 text-small text-fg-muted">{lookupError}</p>
				<Button variant="secondary" size="sm" href={base}>Back to the workspace</Button>
			</div>
		</div>
	{:else}
		<div class="grid h-full place-items-center"><Spinner size={18} /></div>
	{/if}
</div>

{#if view?.canvas.expanded}
	<ExpandOverlay canvas={view.canvas} />
{/if}

{#if view?.canvas.pendingTake}
	{@const take = view.canvas.pendingTake}
	{@const inside = take.memberIds.length - take.ids.length}
	<ConfirmDialog
		title={`Take "${take.title}" into the workspace?`}
		body={takeDialogBody(inside > 0 ? `The group and the ${plural(inside, "block")} inside it are` : "It is", take.files, take.linked)}
		confirmLabel="Take into workspace"
		busy={view.canvas.takeBusy}
		onconfirm={() => void view?.canvas.confirmTake()}
		oncancel={() => view?.canvas.cancelTake()}
	/>
{/if}

{#if picking && container}
	<ContextPickerDialog {session} title="Add blocks" description="Pick the blocks this project should work from. The agent reads what you add at its next step." initial={[]} taken={container.links} confirm={(count) => (count === 1 ? "Add 1 block" : `Add ${count} blocks`)} busy={linking} onconfirm={(refs) => void linkPicked(refs)} onclose={() => (picking = false)} />
{/if}

{#if repoAnchor && container}
	<Menu anchor={repoAnchor} placement="bottom-end" width={340} label="Add a repository" onclose={() => (repoAnchor = null)}>
		{#each addable as repo (repo.repoId)}
			<MenuItem onselect={() => void attachRepo(repo.repoId, "worktree")}><span data-add-repo-option={repo.fullName}><span class="font-mono">{repo.fullName}</span>, as a worktree</span></MenuItem>
			<MenuItem onselect={() => void attachRepo(repo.repoId, "readonly")}><span><span class="font-mono">{repo.fullName}</span>, read-only</span></MenuItem>
		{:else}
			<p class="m-0 px-3 py-2 text-small text-fg-muted">Every repository of the workspace is in this project. Connect more from Pinned, a doc or a canvas.</p>
		{/each}
	</Menu>
{/if}

{#if menuAnchor && container}
	{@const target = container}
	{@const anchor = menuAnchor}
	<Menu {anchor} placement="bottom-end" width={248} label="Project menu" onclose={() => (menuAnchor = null)}>
		{#if menuHasViews}
			<!-- The spec's page has no tabs: the views are here. -->
			<MenuItem onselect={() => void goto(hrefFor("files"))}>Files</MenuItem>
			<MenuItem onselect={() => void goto(hrefFor("changes"))}>Git</MenuItem>
			<!-- A phone's footer has no Terminal of its own; a wider window has it there. -->
			{#if canEdit && viewport.phone}<MenuItem onselect={() => session.openTerminal()}>Terminal</MenuItem>{/if}
			<MenuItem onselect={() => void goto(hrefFor("apps"))}>Apps</MenuItem>
			<MenuItem onselect={() => void goto(`${hrefFor("apps")}#ports`)}>Ports</MenuItem>
			{#if canEdit}<MenuDivider />{/if}
		{:else if viewport.phone && canEdit}
			<!-- A phone's project page has tabs for the views; the terminal is here. -->
			<MenuItem onselect={() => session.openTerminal()}>Terminal</MenuItem>
			<MenuDivider />
		{/if}
		{#if canEdit}
			<MenuItem onselect={() => (renaming = true)}>Rename</MenuItem>
			<MenuItem onselect={() => (depthDraft = target.verificationDepth ?? "")}>Verification depth…</MenuItem>
			<MenuItem onselect={() => void session.chatLogToCanvas(target.id)}>{target.chatLogBlockId ? "Show chat log in the workspace" : "Add chat log to the workspace"}</MenuItem>
			<MenuItem disabled={target.status === "creating"} onselect={() => session.takeFiles(target.id)}>Take files into the workspace…</MenuItem>
			<MenuItem disabled={target.status === "creating"} onselect={() => (shotAnchor = anchor)}>Take a screenshot…</MenuItem>
			<MenuDivider />
			<MenuItem onselect={() => session.closeContainer(target.id, target.slug)}>Close project</MenuItem>
			<MenuItem tone="danger" onselect={() => session.deleteContainer(target.id, target.slug)}>Delete project…</MenuItem>
		{/if}
	</Menu>
{/if}

{#if container && canEdit}
	{#key container.slug}
		<ScreenshotPopover workspaceId={container.workspaceId} container={container.slug} anchor={shotAnchor} onclose={() => (shotAnchor = null)} />
	{/key}
{/if}

{#if depthDraft !== null && container}
	{@const target = container}
	<Modal width={460} label="Verification depth" onclose={() => (depthDraft = null)}>
		<DialogHeader title="Verification depth" description="How far this project's agent goes to verify its work. Slow runs are always scoped to what changed, and never hold up finishing." />
		<DialogBody>
			<div data-project-verification-depth>
				<Select
					label="Verification depth"
					full
					value={depthDraft}
					options={[
						{ value: "", label: `The workspace's (${session.workspace?.verificationDepth ?? "standard"})` },
						{ value: "quick", label: "Quick: fast checks and the tests next to the change" },
						{ value: "standard", label: "Standard: also the wider checks the repository asks for, once" },
						{ value: "thorough", label: "Thorough: also the slow suites that cover the change" },
					]}
					onchange={(value) => (depthDraft = value)}
				/>
			</div>
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" size="md" onclick={() => (depthDraft = null)}>Cancel</Button>
			<Button variant="primary" size="md" onclick={() => void saveDepth(target.id, depthDraft ?? "")}>Save</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if pending}
	<ConfirmDialog title="Discard unsaved changes?" body="The open file has changes that are not saved. Leaving drops them." confirmLabel="Discard changes" tone="danger" onconfirm={leave} oncancel={() => (pending = null)} />
{/if}
