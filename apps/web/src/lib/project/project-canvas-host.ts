import { docIds, parseDocId, type Block, type CanvasSnapshot } from "@yard/shared/canvas";
import { containerStatusInfo } from "@yard/shared/ui/app/container-status.ts";
import { api, unwrap } from "#lib/api.ts";
import type { CanvasHost } from "#lib/canvas/host.ts";
import type { RepoHost } from "#lib/code/repos-host.ts";
import { projectState } from "#lib/container/done-bar.ts";
import { planStep, projectPlan } from "#lib/container/progress.ts";
import { monitorUi } from "#lib/monitors/ui.svelte.ts";
import { hub } from "#lib/realtime/hub.ts";
import { tabName } from "#lib/state/sheets.svelte.ts";
import { uploadFile } from "#lib/uploads.ts";
import type { CanvasBinding, Presence, ProjectContext } from "./project-context.svelte.ts";
import { repoSourceRequest, selectionRequest, specBlockRequest } from "./start-requests.ts";

/** What the canvas host reaches of the context that its public surface does not show. */
export interface HostAccess {
	/** The project's id; set once the row is known. */
	id(): string;
	/** This tab's cursor, selection and drag on the canvas: kept, and announced to the others here. */
	presence(presence: Presence): void;
	/** The project canvas, while it is the page shown. */
	projectCanvas(): CanvasBinding | null;
	/** The repositories of the loaded project. */
	repos(): RepoHost;
}

/** What `CanvasState` is built with. Getters read the context's state, so the canvas follows it. `run` is a slug, or null for the project canvas. */
export function buildCanvasHost(ctx: ProjectContext, access: HostAccess, run: string | null, snapshot: () => CanvasSnapshot | null): CanvasHost {
	const base = () => `/${ctx.orgSlug}/w/${ctx.project?.slug ?? ctx.slug}`;
	const titleOf = (block: Block) => ctx.titleOf(block);
	const projectHistory = {
		get commits() {
			return ctx.history?.commits ?? [];
		},
		restore: async (sha: string) => {
			if (!ctx.history) throw new Error("The history is not loaded.");
			await ctx.history.revert(sha);
		},
	};
	return {
		get workspaceId() {
			return access.id();
		},
		container: run,
		get docId() {
			return run ? docIds.container(access.id(), run) : docIds.sheet(access.id(), ctx.sheetId);
		},
		socket: hub,
		get readOnly() {
			return ctx.readOnly || ctx.lagging || (!run && ctx.sheetReadOnly);
		},
		// The sheets this person may open, for "Show on sheet…" and for drawing mirrors. A run's canvas has none.
		get sheets() {
			return run ? undefined : (ctx.sheets?.items ?? []).map((sheet) => ({ id: sheet.id, name: tabName(sheet), docId: sheet.docId, canEdit: sheet.role !== "viewer" }));
		},
		// A canvas keeps what is added to it in the project's library, and links it.
		gathersInto: run
			? undefined
			: (docId: string) => {
					const id = parseDocId(docId)?.sheet;
					const sheet = id ? ctx.sheets?.byId(id) : undefined;
					return sheet?.kind === "canvas" ? docIds.workspace(access.id()) : null;
				},
		get showHidden() {
			return !run && ctx.showHidden;
		},
		setShowHidden: run ? undefined : (on: boolean) => (ctx.showHidden = on),
		openSheet: run ? undefined : (sheetId: string | null) => ctx.openSheet(sheetId),
		// The connection is lagging: the canvas says so (and is read-only, see above) until pings are healthy again.
		get lagging() {
			return ctx.lagging;
		},
		// The canvas goes read-only on this at once, and reads its document again (see `CanvasState`).
		get runnerOffline() {
			return ctx.project !== null && !ctx.runnerOnline;
		},
		get runnerOfflineSince() {
			return ctx.runnerOfflineSince;
		},
		get snapshot() {
			return snapshot();
		},
		get user() {
			return { id: ctx.user.id, name: ctx.user.name };
		},
		get people() {
			return ctx.people.filter((person) => person.view === (run ?? "canvas"));
		},
		sendPresence: (cursor, selection, drag) => {
			access.presence({ cursor, selection, drag });
		},
		fileUrl: (path, from) => ctx.fileUrl(path, from ?? run),
		repoFile: (repo, path, line) => {
			const query = new URLSearchParams();
			const own = run ? ctx.runs.find((c) => c.slug === run)?.repos.find((r) => r.slug === repo && r.mode === "worktree" && !r.worktreeRemoved) : undefined;
			if (own) query.set("tab", "files");
			query.set("root", own ? repo : `repo:${repo}`);
			query.set("path", path);
			if (line) query.set("line", String(line));
			return { href: `${own ? ctx.runHref(run!) : `${base()}/everything`}?${query}`, worktree: !!own };
		},
		upload: (file, onProgress) => uploadFile(access.id(), file, { container: run ?? undefined, onProgress }),
		toast: (text, tone, action) => ctx.toast(text, tone, action),
		// "Create spec →" / "Work →", "Write spec" / "Start work": the Start work dialog, which makes an item and starts it.
		createSpec: (blocks, flow) => ctx.startWork.compose(selectionRequest(blocks, titleOf, flow)),
		writeSpec: run ? undefined : (block, links, flow) => ctx.startWork.compose(specBlockRequest(block, links, titleOf, flow)),
		// Stats are the project's: a run does not make them.
		addStat: run ? undefined : (at) => ctx.addStat(at),
		startPrototype: run ? undefined : (blockIds) => access.projectCanvas()?.startPrototype?.(blockIds),
		addPrototype: run ? undefined : (at) => access.projectCanvas()?.addPrototype?.(at),
		prototypeHref: run ? undefined : (blockId) => `${base()}/prototypes/${encodeURIComponent(blockId)}`,
		askAgent: run ? (text, blockIds) => ctx.askProject(run, text, blockIds) : undefined,
		get agentWorking() {
			return run ? ctx.runs.find((c) => c.slug === run)?.agentState === "running" : undefined;
		},
		fileHref: (path, dir) => ctx.files.fileHref(run ? { scope: "container", container: run } : { scope: "workspace" }, path, dir),
		sidebarPins: run
			? undefined
			: {
					isPinned: (block) => ctx.pins.isPinned({ kind: "block", id: block.id }),
					toggle: (block) => ctx.pins.toggle({ kind: "block", id: block.id, label: block.title || "Untitled", blockType: block.type, sheetId: ctx.sheetId }),
				},
		// "Add", then "Monitor", and "Draft monitors" on selected repositories: the drafting dialog, for the open tab.
		addMonitor: run ? undefined : (_at, repoIds) => monitorUi.draftMonitors({ repoIds, sheetId: ctx.sheetId }),
		openContainer: (id, slug) => ctx.openRun(id, slug),
		askAbout: (blockIds) => ctx.askAbout(blockIds),
		loadMembers: async () => {
			const share = await unwrap(api.GET("/v1/workspaces/{ws}/share", { params: { path: { ws: access.id() } } }));
			return share.members.filter((member) => member.role !== null).map((member) => ({ id: member.userId, name: member.name }));
		},
		// Blocks whose file waits for a decision between two versions get a CONFLICT badge.
		get conflicts() {
			return new Map([...(ctx.conflicts?.blocksOf(run) ?? new Map()).entries()].map(([blockId, conflict]) => [blockId, { id: conflict.id, path: conflict.path }]));
		},
		openConflict: (id) => ctx.openConflict(id),
		// The runs, open and closed, and what each links: the project canvas draws its "In N projects" and "Done in" labels from these.
		get projects() {
			const state = ctx.runState;
			return [...(state?.items ?? []), ...(state?.closed ?? [])].map((item) => {
				const { state: done, label, prs, closed } = projectState(item);
				// For a spec block that mirrors the run: the tone of its status word, and whether its document can be opened yet.
				const tone = done === "done" ? ("ok" as const) : containerStatusInfo(item.status, { direct: item.flow === "direct", agentState: item.agentState }).tone;
				const openable = item.status !== "creating" || item.agentState === "running" || item.agentState === "awaiting_input";
				// Where its plan is, for the project strip of a prototype in it.
				const at = done === "done" ? null : planStep(projectPlan(item));
				return { id: item.id, slug: item.slug, title: item.title, links: item.links ?? [], state: done, statusLabel: label, prs, closed, tone, openable, ...(at ? { step: `step ${at.at} of ${at.of}` } : {}) };
			});
		},
		loadRepos: () => ctx.loadRepos(),
		addRepo: (id, options) => ctx.addRepo(id, options),
		// Only a board gives a repository back; a run's own canvas shows what the run was given.
		releaseRepo: run ? undefined : (id) => ctx.releaseRepo(id),
		createRepo: (name, options) => ctx.createRepo(name, options),
		connectRepos: () => ctx.connectRepos(),
		// The branch a repository is read at is chosen on the project canvas; a run works in worktrees of its own.
		loadBranches: run ? undefined : (id) => access.repos().loadBranches(id),
		setBranch: run ? undefined : (id, branch) => access.repos().setBranch(id, branch),
		loadPulls: run ? undefined : (id) => access.repos().loadPulls(id),
		projectFrom: run ? undefined : (block, source, intent) => ctx.startWork.compose(repoSourceRequest(block, source, intent, titleOf)),
		setRepoReadOnly: run ? undefined : (id, readOnly) => access.repos().setReadOnly(id, readOnly),
		selectionChanged: (blocks) => ctx.setSelection(blocks),
		attach: (canvas) => ctx.files.attach(run, canvas),
		openFile: (path) => ctx.files.showFile(run ? { scope: "container", container: run } : { scope: "workspace" }, path),
		get monitorsHref() {
			return `${base()}/monitors`;
		},
		linkToContainer: async (id, blockIds) => {
			const runs = ctx.runState;
			if (!runs || !(await runs.link(id, blockIds, run ? null : ctx.sheetId))) throw new Error(runs?.error ?? "The blocks could not be linked.");
			// What the run links now, for the badges: read at once, not when the event about it arrives.
			await runs.refresh(id);
		},
		attachToProjectChat: (id, refs) => void ctx.attachToProjectChat(id, refs),
		unlinkFromContainer: async (id, blockId) => {
			const runs = ctx.runState;
			if (!runs || !(await runs.unlink(id, blockId))) throw new Error(runs?.error ?? "The block could not be unlinked.");
			await runs.refresh(id);
		},
		chatLog: (id) => ctx.runState?.chatLog(id) ?? null,
		report: (id, title) => ctx.reports.view(id, title),
		// A page's own title, description and picture for a link block. Whatever goes wrong, the block just stays as it is.
		linkPreview: async (url) => {
			try {
				return await unwrap(api.POST("/v1/workspaces/{ws}/link-preview", { params: { path: { ws: access.id() } }, body: { url } }));
			} catch {
				return null;
			}
		},
		// The project canvas's commits: Undo goes on into them once this tab's own steps are older (`timeline.ts`).
		// Other sheets undo their own steps only: the history is the first sheet's.
		get savedHistory() {
			return run || ctx.sheetId ? undefined : projectHistory;
		},
		// "Take into workspace" on a run's own canvas: the runner writes those blocks into the project.
		takeIntoWorkspace: run
			? async (blockIds) => {
					const target = ctx.runState?.bySlug(run);
					if (!target) throw new Error("The project is not open.");
					// The files of blocks made here move into the project with them (linked blocks' files are there already).
					const taken = await ctx.files.takeBlocks(run, target.id, blockIds);
					ctx.conflictsArrived(taken.conflicts);
				}
			: undefined,
		unlinkBlock: run
			? async (blockId) => {
					const runs = ctx.runState;
					const target = runs?.bySlug(run);
					if (!runs || !target || !(await runs.unlink(target.id, blockId))) throw new Error(runs?.error ?? "The block could not be unlinked.");
				}
			: undefined,
	};
}
