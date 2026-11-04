/**
 * The workspace overview (Home): the counts of its projects, what the person pinned (a card each, dropped on to pin),
 * and a card per kind of resource with its newest rows, its repositories and its files (the `uploads/` folder first).
 * The rows are the sidebar's own (`SidebarState`), so the two always agree.
 */
import { refKey, type NavDoc, type MissingPinCard, type OverviewTile, type PinnedCard, type ResourceCard, type ResourceCardRow, type WorkRef } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { uploadFile } from "#lib/uploads.ts";
import { RepoData } from "#lib/repos/repo-data.svelte.ts";
import { refOfPin } from "#lib/state/pins.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { projectGroup, projectStatus } from "./project-groups.ts";
import type { SidebarState } from "./sidebar.svelte.ts";
import { relativeTime } from "./time.ts";

/** Rows a card shows. */
const ROWS = 3;
const UPLOADS = "uploads/";
/** Workspace files the overview never lists: the workspace's own bookkeeping. */
const INTERNAL = /^\.(yard|git)\//;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const fileIcon = (path: string) => (/\.(png|jpe?g|gif|webp|svg)$/i.test(path) ? ("image" as const) : /\.(csv|xlsx?)$/i.test(path) ? ("table" as const) : ("file" as const));

/** What a pin is, in words under its title: "Project · Working", "Pull request", "Branch · atlas". */
export function pinnedDetail(row: NavDoc, ref: WorkRef, project?: string): string {
	if (ref.kind === "repo" && ref.ref) {
		const repo = row.title;
		return ref.ref.type === "pr" ? `Pull request · ${repo}` : ref.ref.type === "commit" ? `Commit · ${repo}` : (ref.ref.type as string) === "issue" ? `Issue · ${repo}` : `Branch · ${repo}`;
	}
	switch (ref.kind) {
		case "project":
			return project ? `Project · ${project}` : "Project";
		case "prototype": {
			const round = row.card?.facts?.find((fact) => fact.label === "Round")?.value;
			return round ? `Prototype · Round ${round}` : "Prototype";
		}
		case "repo":
			return row.branch ? `Repository · ${row.branch}` : "Repository";
		case "doc":
			return "Doc";
		case "research":
			return "Research";
		case "file":
			return ref.repoId ? "File · repository" : "File";
		case "block":
			return "Block";
		default:
			return row.card?.kind ?? "";
	}
}

export class OverviewState {
	readonly repos: RepoData;
	/** The workspace's own files, once read: the Files card. */
	files = $state.raw<string[] | null>(null);
	/** Files from the computer going into `uploads/` from the Files card. */
	uploading = $state(false);
	/** What was uploaded here, newest first: listed first on the Files card. */
	#uploaded = $state.raw<string[]>([]);

	constructor(
		private readonly session: WorkspaceSession,
		private readonly sidebar: () => SidebarState | null,
		private readonly base: () => string,
	) {
		this.repos = new RepoData(() => session.workspace!.id);
	}

	/** Reads what the cards show beyond the sidebar's rows: the workspace's files, each repository's pull requests and pushes. */
	async load(): Promise<void> {
		const ws = this.session.workspace!.id;
		void unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws }, query: { scope: "workspace" } } }))
			.then((list) => (this.files = list.files.filter((file) => !INTERNAL.test(file))))
			.catch(() => (this.files = []));
	}

	/**
	 * Files from the computer dropped on the Files card: each goes into the workspace's `uploads/`, as Upload on the Files
	 * page does, and the card lists it first.
	 */
	async upload(files: readonly File[]): Promise<void> {
		const session = this.session;
		if (!files.length || this.uploading) return;
		if (!session.canEdit) return void session.toast("You can view this workspace: nothing can be uploaded.", "error");
		this.uploading = true;
		const made: string[] = [];
		try {
			for (const file of files) {
				try {
					made.push((await uploadFile(session.workspace!.id, file)).path);
				} catch (err) {
					session.toast(err instanceof Error && err.message ? err.message : `${file.name || "The file"} could not be uploaded.`, "error");
				}
			}
		} finally {
			this.uploading = false;
		}
		if (!made.length) return;
		this.#uploaded = [...made.reverse(), ...this.#uploaded.filter((path) => !made.includes(path))];
		this.files = [...new Set([...(this.files ?? []), ...made])];
		session.toast(made.length === 1 ? `Uploaded ${made[0]}` : `Uploaded ${made.length} files to ${UPLOADS}`);
		void this.load();
	}

	/** The pull requests and pushes of the repositories listed (called from an effect: it reads them once each). */
	loadRepos(): void {
		for (const mount of this.sidebar()?.mountedRepos ?? []) {
			void this.repos.loadPulls(mount.id);
			void this.repos.loadPushes(mount.slug, mount.main);
		}
	}

	/** The last push to a repository's default branch. */
	#pushedAt(repoId: string): string | undefined {
		const mount = this.sidebar()?.mountedRepos.find((repo) => repo.id === repoId);
		return mount ? this.repos.pushesOf(mount.slug, mount.main).items[0]?.date : undefined;
	}

	readonly tiles = $derived.by<OverviewTile[]>(() => {
		const containers = this.session.containers;
		const count = (group: ReturnType<typeof projectGroup>) => containers.filter((container) => projectGroup(container) === group).length;
		const projects = `${this.base()}/projects`;
		const goals = this.session.goals?.items ?? [];
		return [
			{ id: "needs_you", count: count("needs_you"), label: "need you", href: projects, tone: "warn" },
			{ id: "working", count: count("running"), label: "working", href: projects },
			{ id: "ready", count: count("review"), label: "ready to review", href: projects },
			{ id: "goals", count: goals.length, label: goals.length === 1 ? "goal" : "goals", ...(goals[0] ? { href: `${this.base()}/g/${encodeURIComponent(goals[0].id)}` } : {}) },
		];
	});

	readonly pinned = $derived.by<PinnedCard[]>(() => {
		const sidebar = this.sidebar();
		if (!sidebar) return [];
		return sidebar.resolvedPins.live.map(({ pin, row }) => {
			const ref = row.ref ?? refOfPin(pin);
			const container = ref.kind === "project" ? this.session.containers.find((one) => one.id === ref.id) : undefined;
			return { key: refKey(ref), title: ref.kind === "repo" && ref.ref ? (ref.label?.startsWith("#") ? ref.label : ref.ref.type === "pr" || (ref.ref.type as string) === "issue" ? `#${ref.ref.number ?? ref.ref.name}` : ref.ref.name) : row.title, detail: pinnedDetail(row, ref, container ? projectStatus(container).label : undefined), icon: this.#iconOf(row, ref), href: row.href, ref };
		});
	});

	/** Pins whose target is archived or gone: a muted card each, to be unpinned. */
	readonly missingPinned = $derived.by<MissingPinCard[]>(() =>
		(this.sidebar()?.missingPins ?? []).map(({ pin, reason }) => {
			const ref = refOfPin(pin);
			return { key: refKey(ref), title: pin.label || pin.path || "Untitled", detail: reason === "archived" ? "Archived" : "Can't be found", ref };
		}),
	);

	#iconOf(row: NavDoc, ref: WorkRef): PinnedCard["icon"] {
		if (ref.kind === "repo" && ref.ref) return ref.ref.type === "pr" ? "pull-request" : ref.ref.type === "commit" ? "commit" : (ref.ref.type as string) === "issue" ? "issue" : "branch";
		return row.icon;
	}

	/** Pins what was dropped, at `at` among the cards (moves it there when it is pinned already). */
	pin(refs: WorkRef[], at: number): void {
		const pins = this.session.pins;
		const taken = refs.filter((ref) => pins.canPin(ref));
		taken.forEach((ref, index) => pins.pin(ref, at + index));
		const skipped = refs.length - taken.length;
		if (skipped) this.session.toast(`${plural(skipped, "thing")} cannot be pinned`, "error");
		else if (taken.length > 1) this.session.toast(`Pinned ${taken.length}`);
	}

	unpin(card: PinnedCard | MissingPinCard): void {
		this.session.pins.unpin(card.ref);
	}

	readonly cards = $derived.by<ResourceCard[]>(() => {
		const sidebar = this.sidebar();
		if (!sidebar) return [];
		const base = this.base();
		const kinds = sidebar.kinds;
		const live = (rows: NavDoc[]) => rows.filter((row) => !row.archived);
		const rowOf = (row: NavDoc, detail?: string): ResourceCardRow => ({ key: row.id, title: row.title, ...(detail ? { detail } : {}), icon: row.icon, href: row.href, ...(row.ref || row.kind ? { ref: row.ref ?? ({ kind: (row.kind === "canvas" ? "canvas" : row.kind ?? "doc") as WorkRef["kind"], id: row.id, label: row.title } satisfies WorkRef) } : {}), ...(row.mono ? { mono: true } : {}) });
		const fact = (row: NavDoc, label: string) => row.card?.facts?.find((one) => one.label === label)?.value;
		const showDocs = () => {
			sidebar.tree.fold("docs", false);
			sidebar.tree.foldPane("resources", false);
		};
		const docs = live(kinds.docs);
		const prototypes = live(kinds.prototypes);
		const sheets = live(kinds.canvases);
		const repos = live(kinds.repos);
		const research = live(kinds.research);
		const cards: ResourceCard[] = [
			{ id: "docs", label: "Docs", icon: "file-text", count: docs.length, rows: docs.slice(0, ROWS).map((row) => rowOf(row, fact(row, "Created") ? `Created ${fact(row, "Created")}` : undefined)), all: { onselect: showDocs }, empty: "No docs yet" },
			{ id: "prototypes", label: "Prototypes", icon: "square-dashed", count: prototypes.length, rows: prototypes.slice(0, ROWS).map((row) => rowOf(row, fact(row, "Round") ? `Round ${fact(row, "Round")}` : undefined)), all: { href: `${base}/prototypes` }, empty: "No prototypes yet" },
			{ id: "sheets", label: "Sheets", icon: "grid", count: sheets.length, rows: sheets.slice(0, ROWS).map((row) => rowOf(row, row.detail)), all: { href: `${base}/canvases` }, empty: "No sheets yet" },
			{
				id: "repos",
				label: "Repositories",
				icon: "repo",
				count: repos.length,
				rows: repos.slice(0, ROWS).map((row) => {
					const pulls = this.repos.pullsOf(row.id);
					const pushed = this.#pushedAt(row.id);
					const detail = [row.branch, pulls.loaded && !pulls.error ? plural(pulls.items.length, "open PR") : "", pushed ? `pushed ${relativeTime(pushed)}` : ""].filter(Boolean).join(" · ");
					return { ...rowOf(row, detail), title: row.card?.title ?? row.title, mono: false };
				}),
				all: { href: `${base}/repos` },
				empty: "No repositories yet",
			},
			this.#filesCard(),
			...(research.length ? [{ id: "research", label: "Research", icon: "search" as const, count: research.length, rows: research.slice(0, ROWS).map((row) => rowOf(row, row.status?.label ?? row.detail)) }] : []),
		];
		return cards;
	});

	#filesCard(): ResourceCard {
		const base = this.base();
		const files = this.files ?? [];
		const uploads = [...this.#uploaded.filter((path) => files.includes(path)), ...files.filter((file) => file.startsWith(UPLOADS) && !this.#uploaded.includes(file))];
		const href = (path: string) => `${base}/files?path=${encodeURIComponent(path)}`;
		const rows: ResourceCardRow[] = [
			{ key: UPLOADS, title: UPLOADS, detail: `Images and files people attached · ${uploads.length}`, icon: "folder", href: `${base}/files?dir=uploads` },
			...uploads.slice(0, ROWS).map((path) => ({ key: path, title: path, icon: fileIcon(path), href: href(path), ref: { kind: "file" as const, id: path, label: path.split("/").pop() ?? path, path } })),
		];
		return {
			id: "files",
			label: "Files",
			icon: "folder",
			count: files.length,
			rows: this.files === null ? [] : rows,
			all: { href: `${base}/files` },
			empty: this.files === null ? "Reading the files…" : "No files yet",
			...(this.session.canEdit ? { drop: { label: `Drop to upload into ${UPLOADS}`, busy: this.uploading } } : {}),
		};
	}
}
