import { contextual, docIds, parseDocId, type CanvasSnapshot } from "@yard/shared/canvas";
import { containerStatusInfo } from "@yard/shared/ui/app/container-status.ts";
import { api, unwrap } from "#lib/api.ts";
import type { CanvasHost } from "#lib/canvas/host.ts";
import type { RepoHost } from "#lib/code/repos-host.ts";
import { projectState } from "#lib/container/done-bar.ts";
import { planStep, projectPlan } from "#lib/container/progress.ts";
import { monitorUi } from "#lib/monitors/ui.svelte.ts";
import { hub } from "#lib/realtime/hub.ts";
import { uploadFile } from "#lib/uploads.ts";
import { blockRef } from "#lib/workspace/context-ref.ts";
import { tabName } from "./sheets.svelte.ts";
import type { Presence } from "./workspace-core.svelte.ts";
import type { CanvasBinding } from "./workspace-types.ts";
import type { WorkspaceSession } from "./workspace.svelte.ts";

/** What the canvas host reaches of the session that its public surface does not show. */
export interface HostAccess {
	/** The workspace's id; set once the row is known. */
	id(): string;
	/** This tab's cursor, selection and drag on the canvas: kept, and announced to the others here. */
	presence(presence: Presence): void;
	/** The workspace canvas, while it is the page shown. */
	workspaceCanvas(): CanvasBinding | null;
	/** The repositories of the loaded workspace. */
	repos(): RepoHost;
}

/** What `CanvasState` is built with. Getters read this session's state, so the canvas follows it. `container` is a slug, or null for the workspace canvas. */
export function buildCanvasHost(session: WorkspaceSession, access: HostAccess, container: string | null, snapshot: () => CanvasSnapshot | null): CanvasHost {
	const workspaceHistory = {
		get commits() {
			return session.history?.commits ?? [];
		},
		restore: async (sha: string) => {
			if (!session.history) throw new Error("The history is not loaded.");
			await session.history.revert(sha);
		},
	};
	return {
	get workspaceId() {
		return access.id();
	},
	container,
	get docId() {
		return container ? docIds.container(access.id(), container) : docIds.sheet(access.id(), session.sheetId);
	},
	socket: hub,
	get readOnly() {
		return session.readOnly || session.lagging || (!container && session.sheetReadOnly);
	},
	// The sheets this person may open, for "Show on sheet…" and for drawing mirrors. A project's canvas has none.
	get sheets() {
		return container ? undefined : (session.sheets?.items ?? []).map((sheet) => ({ id: sheet.id, name: tabName(sheet), docId: sheet.docId, canEdit: sheet.role !== "viewer" }));
	},
	// A canvas keeps what is added to it in the workspace's library, and links it: every canvas is the whole workspace's.
	gathersInto: container
		? undefined
		: (docId: string) => {
				const id = parseDocId(docId)?.sheet;
				const sheet = id ? session.sheets?.byId(id) : undefined;
				return sheet?.kind === "canvas" ? docIds.workspace(access.id()) : null;
			},
	get showHidden() {
		return !container && session.showHidden;
	},
	setShowHidden: container ? undefined : (on: boolean) => (session.showHidden = on),
	openSheet: container
		? undefined
		: (sheetId: string | null, blockId?: string) => {
				if (blockId) session.showOnCanvasLater(blockId);
				session.openSheet(sheetId);
			},
	// The connection is lagging: the canvas says so (and is read-only, see above) until pings are healthy again.
	get lagging() {
		return session.lagging;
	},
	// The canvas goes read-only on this at once, and reads its document again (see `CanvasState`).
	get runnerOffline() {
		return session.workspace !== null && !session.runnerOnline;
	},
	get runnerOfflineSince() {
		return session.runnerOfflineSince;
	},
	get snapshot() {
		return snapshot();
	},
	get user() {
		return { id: session.user.id, name: session.user.name };
	},
	get people() {
		return container ? session.people.filter((person) => person.view === container) : session.canvasPeople;
	},
	sendPresence: (cursor, selection, drag) => {
		access.presence({ cursor, selection, drag });
	},
	fileUrl: (path, from) => session.fileUrl(path, from ?? container),
	repoFile: (repo, path, line) => {
		const query = new URLSearchParams();
		const own = container ? session.containers.find((c) => c.slug === container)?.repos.find((r) => r.slug === repo && r.mode === "worktree" && !r.worktreeRemoved) : undefined;
		if (own) query.set("tab", "files");
		query.set("root", own ? repo : `repo:${repo}`);
		query.set("path", path);
		if (line) query.set("line", String(line));
		const base = own ? session.containerHref(container!) : `/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}/everything`;
		return { href: `${base}?${query}`, worktree: !!own };
	},
	upload: (file, onProgress) => uploadFile(access.id(), file, { container: container ?? undefined, onProgress }),
	toast: (text, tone, action) => session.toast(text, tone, action),
	createSpec: (blocks, flow) => {
		// "Start work" in the workspace (a prototype block's), and a prototype's "Write spec": the overview's composer, as
		// everywhere else, with the blocks in the context ("Write spec" starts with its spec first).
		const prototypes = blocks.length > 0 && blocks.every((block) => block.type === "prototype");
		if (!container && session.work && (flow === "direct" || (flow === "spec" && prototypes))) {
			session.work.start({ mode: "work", specFirst: flow === "spec", refs: blocks.filter(contextual).map((block) => blockRef(block, session.sheetId, session.titleOf(block))) });
			return;
		}
		session.createSpec(blocks, container, undefined, flow);
	},
	writeSpec: container ? undefined : (block, links, flow) => session.writeSpec(block, links, flow),
	// Stats are the workspace's: a project does not make them. A block's log opens in the workspace's chat panel.
	addStat: container ? undefined : (at) => session.addStat(at),
	// A prototype is started in the workspace, by the workspace agent in a chat of the block's own; a project's agent makes its own when asked in its chat.
	startPrototype: container ? undefined : (blockIds) => access.workspaceCanvas()?.startPrototype?.(blockIds),
	addPrototype: container ? undefined : (at) => access.workspaceCanvas()?.addPrototype?.(at),
	// Goals were removed: no Goal tile in the Add menu, and a goal block left on a canvas opens nothing.
	prototypeHref: container ? undefined : (blockId) => `/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}/prototypes/${encodeURIComponent(blockId)}`,
	askAgent: container ? (text, blockIds) => session.askProject(container, text, blockIds) : undefined,
	get agentWorking() {
		return container ? session.containers.find((c) => c.slug === container)?.agentState === "running" : undefined;
	},
	fileHref: (path, dir) => session.files.fileHref(container ? { scope: "container", container } : { scope: "workspace" }, path, dir),
	openBlockLog: container ? undefined : (blockId, sheetId, title, kind) => void session.openBlockLog(blockId, sheetId, title, kind),
	// "Add", then "Monitor", and "Draft monitors" on selected repositories: the drafting dialog, for the open tab.
	sidebarPins: container
		? undefined
		: {
				isPinned: (block) => session.pins.isPinned({ kind: "block", id: block.id }),
				toggle: (block) => session.pins.toggle({ kind: "block", id: block.id, label: block.title || "Untitled", blockType: block.type, sheetId: session.sheetId }),
			},
	addMonitor: container ? undefined : (_at, repoIds) => monitorUi.draftMonitors({ repoIds, sheetId: session.sheetId }),
	openContainer: (id, slug) => session.openContainer(id, slug),
	askAbout: (ids) => session.askAbout(ids),
	loadMembers: async () => {
		const share = await unwrap(api.GET("/v1/workspaces/{ws}/share", { params: { path: { ws: access.id() } } }));
		return share.members.filter((member) => member.role !== null).map((member) => ({ id: member.userId, name: member.name }));
	},
	// Blocks whose file waits for a decision between two versions get a CONFLICT badge.
	get conflicts() {
		return new Map([...(session.conflicts?.blocksOf(container) ?? new Map()).entries()].map(([blockId, conflict]) => [blockId, { id: conflict.id, path: conflict.path }]));
	},
	openConflict: (id) => session.openConflict(id),
	// The projects, open and closed, and what each links: the workspace canvas draws its "In N projects" and "Done in" labels from these.
	get projects() {
		const state = session.containerState;
		return [...(state?.items ?? []), ...(state?.closed ?? [])].map((item) => {
			const { state: done, label, prs, closed } = projectState(item);
			// For a spec block that mirrors the project: the tone of its status word, and whether its document can be opened yet.
			const tone = done === "done" ? ("ok" as const) : containerStatusInfo(item.status, { direct: item.flow === "direct", agentState: item.agentState }).tone;
			const openable = item.status !== "creating" || item.agentState === "running" || item.agentState === "awaiting_input";
			// Where its plan is, for the project strip of a prototype in it.
			const at = done === "done" ? null : planStep(projectPlan(item));
			return { id: item.id, slug: item.slug, title: item.title, links: item.links ?? [], state: done, statusLabel: label, prs, closed, tone, openable, ...(at ? { step: `step ${at.at} of ${at.of}` } : {}) };
		});
	},
	loadRepos: () => session.loadRepos(),
	addRepo: (id, options) => session.addRepo(id, options),
	// Only a board gives a repository back; a project's own canvas shows what the project was given.
	releaseRepo: container ? undefined : (id) => session.releaseRepo(id),
	get createRepo() {
		return session.createRepo ?? undefined;
	},
	connectRepos: () => session.connectRepos(),
	// The branch a repository is read at is chosen on the workspace canvas; a project works in worktrees of its own.
	loadBranches: container ? undefined : (id) => access.repos().loadBranches(id),
	setBranch: container ? undefined : (id, branch) => access.repos().setBranch(id, branch),
	// Projects start from a repository's pull requests and branches on the workspace canvas, where the repo block reads it.
	loadPulls: container ? undefined : (id) => access.repos().loadPulls(id),
	projectFrom: container ? undefined : (block, source, intent) => session.projectFrom(block, source, intent),
	setRepoReadOnly: container ? undefined : (id, readOnly) => access.repos().setReadOnly(id, readOnly),
	selectionChanged: (blocks) => session.setSelection(blocks),
	attach: (canvas) => session.files.attach(container, canvas),
	openFile: (path) => session.files.showFile(container ? { scope: "container", container } : { scope: "workspace" }, path),
	get monitorsHref() {
		return `/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}/monitors`;
	},
	linkToContainer: async (id, blockIds) => {
		const containers = session.containerState;
		if (!containers || !(await containers.link(id, blockIds, container ? null : session.sheetId))) throw new Error(containers?.error ?? "The blocks could not be linked.");
		// What the project links now, for the badges: read at once, not when the event about it arrives.
		await containers.refresh(id);
	},
	attachToProjectChat: (id, refs) => void session.attachToProjectChat(id, refs),
	unlinkFromContainer: async (id, blockId) => {
		const containers = session.containerState;
		if (!containers || !(await containers.unlink(id, blockId))) throw new Error(containers?.error ?? "The block could not be unlinked.");
		await containers.refresh(id);
	},
	chatLog: (id) => session.containerState?.chatLog(id) ?? null,
	report: (id, title) => session.reports.view(id, title),
	// A page's own title, description and picture for a link block. Whatever goes wrong, the block just stays as it is.
	linkPreview: async (url) => {
		try {
			return await unwrap(api.POST("/v1/workspaces/{ws}/link-preview", { params: { path: { ws: access.id() } }, body: { url } }));
		} catch {
			return null;
		}
	},
	// The workspace canvas's commits: Undo goes on into them once this session's own steps are older (`timeline.ts`).
	// Other sheets undo their own steps only: the history is the first sheet's.
	get savedHistory() {
		return container || session.sheetId ? undefined : workspaceHistory;
	},
	// "Take into workspace" on a project's own canvas: the runner writes those blocks into the workspace.
	takeIntoWorkspace: container
		? async (blockIds) => {
				const target = session.containerState?.bySlug(container);
				if (!target) throw new Error("The project is not open.");
				// The files of blocks made here move into the workspace with them (linked blocks' files are there already).
				const taken = await session.files.takeBlocks(container, target.id, blockIds);
				session.conflictsArrived(taken.conflicts);
			}
		: undefined,
	unlinkBlock: container
		? async (blockId) => {
				const containers = session.containerState;
				const target = containers?.bySlug(container);
				if (!containers || !target || !(await containers.unlink(target.id, blockId))) throw new Error(containers?.error ?? "The block could not be unlinked.");
			}
		: undefined,
	};
}
