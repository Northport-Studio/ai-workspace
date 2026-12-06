/**
 * The command palette of an open workspace (⌘K / Ctrl+K, the sidebar's search icon): one search over its projects,
 * docs, sheets, prototypes, the chats of its projects, the blocks of its canvas, the settings pages and the quick
 * actions. It searches only what this tab already has. The workspace layout owns one and
 * draws it with the shared `CommandPalette`.
 */
import { openAccount } from "#lib/account/tabs.ts";
import { goto } from "$app/navigation";
import { selectionRefs } from "#lib/workspace/context-ref.ts";
import type { Block } from "@yard/shared/canvas";
import { openConnectRepos } from "#lib/repos/connect.ts";
import { ACCOUNT_SECTIONS, SETTINGS_SECTIONS } from "#lib/format/settings-sections.ts";
import type { WorkspaceDto, WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { openOrgSettings } from "#lib/org-settings/tabs.ts";
import { openSettings, SETTINGS_TABS } from "#lib/settings/tabs.ts";
import { tabName } from "#lib/state/sheets.svelte.ts";
import { libraryHref } from "#lib/library/screen.svelte.ts";
import { mainCanvasHref, tabHref } from "#lib/workspace/places.ts";
import { prototypeHref } from "#lib/workspace/nav-items.svelte.ts";
import { projectNeed } from "#lib/workspace/home-lists.ts";
import { projectStatus } from "#lib/workspace/project-groups.ts";
import { filesOnScreen } from "#lib/files/files-list.svelte.ts";
import { formatKeys } from "#lib/hotkey-match.ts";
import type { IconName } from "@yard/shared/ui";
import { flatten, rank, type PaletteCommand, type PaletteSection } from "./rank.ts";
import { resultHref, resultKind, ServerSearch } from "#lib/search/search.svelte.ts";

/** The icon of a row whose command names none: what its section lists. */
const SECTION_ICON: Record<string, IconName> = { Projects: "layers", Docs: "file", Prototypes: "monitor", Sheets: "sheet", Chats: "chat", Blocks: "note", Settings: "gear", Actions: "plus", Workspaces: "grid" };
/** ⌘↵ / Ctrl+↵ in the palette: search everything for what is typed, on the Search page. */
export const ACT_KEYS = "Mod+Enter";
/** At most this many of the server's results show in the palette; the Search page has the rest. */
const SERVER_ROWS = 8;
/** The quick actions' own icons: where they go or what they make. */
const ACTION_ICON: Record<string, IconName> = {
	"new-note": "note",
	"create-spec": "file-text",
	"connect-repo": "repo",
	share: "users",
	terminal: "terminal",
	sidebar: "panel-left",
	chat: "chat",
	home: "home",
	projects: "layers",
	canvas: "sheet",
	repositories: "repo",
	insights: "activity",
	apps: "grid",
	history: "history",
	files: "folder",
	monitors: "activity",
	"feedback-inbox": "feedback",
	shortcuts: "help",
	signout: "logout",
};

/** What the palette acts through: the session and the frame around it. */
export interface PaletteContext {
	session: () => WorkspaceSession | null;
	orgSlug: () => string;
	orgAdmin: () => boolean;
	/** The person may open a terminal here (not a viewer, the workspace is ready). */
	canTerminal: () => boolean;
	newWorkspace: () => void;
	share: () => void;
	signOut: () => void;
	/** On organisation pages (no session): the organisation's workspaces, to open one. */
	workspaces?: () => WorkspaceDto[];
}

/** How many projects are suggested before anything is typed. */
const RECENT_PROJECTS = 5;
export const HOTKEYS_DOCS = "/docs/reference/hotkeys";

export class CommandPalette {
	open = $state(false);
	query = $state("");
	/** The row the selection is on, in the order the rows are shown. */
	selected = $state(0);

	/** The server's results for what is typed: they arrive after the palette's own and go under them. */
	readonly server: ServerSearch;

	constructor(private readonly context: PaletteContext) {
		this.server = new ServerSearch(() => context.session()?.workspace?.id);
	}

	readonly commands: PaletteCommand[] = $derived.by(() => this.#build().map((command) => (command.icon ? command : { ...command, icon: ACTION_ICON[command.id.replace(/^action:/, "")] ?? SECTION_ICON[command.section] })));
	/** Something is typed in a workspace: ⌘↵ searches everything for it on the Search page. */
	readonly canAct: boolean = $derived.by(() => this.query.trim() !== "" && !!this.context.session()?.workspace);
	/** A project can be started about what is typed: the last action says so. */
	readonly #canStart: boolean = $derived.by(() => {
		const session = this.context.session();
		return this.query.trim() !== "" && !!session?.canEdit && !!session.work;
	});
	/** The server's results not already among the palette's own rows. */
	readonly #everywhere: PaletteCommand[] = $derived.by(() => {
		const session = this.context.session();
		const workspace = session?.workspace;
		if (!session || !workspace || !this.query.trim()) return [];
		const local = new Set(this.commands.map((command) => command.id));
		const base = `/${this.context.orgSlug()}/w/${workspace.slug}`;
		const slugOf = (id: string) => session.containers.find((container) => container.id === id)?.slug;
		return this.server.results
			.filter((result) => !local.has(result.ref))
			.slice(0, SERVER_ROWS)
			.map((result) => {
				const kind = resultKind(result);
				return { id: `found:${result.ref}`, section: "Everywhere", title: result.title || "Untitled", hint: result.snippet?.replace(/[«»]/g, "") ?? kind.label, icon: kind.icon, run: () => void goto(resultHref(result, base, slugOf)) };
			});
	});
	readonly sections: PaletteSection[] = $derived.by(() => {
		let ranked = rank(this.commands, this.query);
		if (this.#everywhere.length) ranked = [...ranked, { section: "Everywhere", items: this.#everywhere }];
		if (this.canAct) {
			const all: PaletteCommand = { id: "action:search-everything", section: "Actions", title: `Search everything for ${this.query.trim()}`, icon: "search", shortcut: formatKeys(ACT_KEYS), run: () => this.#searchEverything() };
			ranked = withAction(ranked, all);
		}
		if (!this.#canStart) return ranked;
		return withAction(ranked, { id: "action:start-about", section: "Actions", title: `Start a project about ${this.query.trim()}`, icon: "plus", run: () => this.#startAbout() });
	});
	readonly rows: PaletteCommand[] = $derived(flatten(this.sections));

	show(): void {
		this.query = "";
		this.server.set("");
		this.selected = 0;
		this.open = true;
	}

	close(): void {
		this.open = false;
		this.server.stop();
	}

	toggle(): void {
		if (this.open) this.close();
		else this.show();
	}

	search(query: string): void {
		this.query = query;
		this.selected = 0;
		if (this.context.session()?.workspace) this.server.set(query);
	}

	/** Moves the selection by `delta` rows, round the ends. */
	move(delta: number): void {
		const count = this.rows.length;
		if (count === 0) return;
		this.selected = (((this.selected + delta) % count) + count) % count;
	}

	/** Runs the row at `index` (the selected one by default); the palette closes first. */
	pick(index = this.selected): void {
		const command = this.rows[index];
		if (!command) return;
		this.close();
		command.run();
	}

	/** ⌘↵: the Search page, for what was typed. */
	act(): void {
		if (!this.canAct) return;
		this.close();
		this.#searchEverything();
	}

	#searchEverything(): void {
		const workspace = this.context.session()?.workspace;
		if (workspace) void goto(`/${this.context.orgSlug()}/w/${workspace.slug}/search?q=${encodeURIComponent(this.query.trim())}`);
	}

	#startAbout(): void {
		this.context.session()?.work?.start({ mode: "work", text: this.query.trim() });
	}

	#build(): PaletteCommand[] {
		const session = this.context.session();
		const orgSlug = this.context.orgSlug();
		const workspace = session?.workspace;
		if (!session || !workspace) return this.#orgCommands(orgSlug);
		const base = `/${orgSlug}/w/${workspace.slug}`;
		const commands: PaletteCommand[] = [];

		// ── Projects, each with where it stands ("Asks a question", "Working") ──
		session.containers.forEach((container, i) => {
			const state = projectNeed(container)?.label ?? projectStatus(container).label;
			commands.push({ id: `project:${container.id}`, section: "Projects", title: container.title, hint: state, keywords: `project ${container.slug}`, suggested: i < RECENT_PROJECTS, run: () => session.openContainer(container.id, container.slug) });
		});
		for (const container of session.containerState?.closed ?? []) {
			commands.push({ id: `project:${container.id}`, section: "Projects", title: container.title, hint: "Closed", keywords: "project closed", run: () => session.openContainer(container.id, container.slug) });
		}

		// ── Docs, prototypes, sheets ───────────────────────────────────
		const library = session.sheets?.library;
		for (const doc of library?.docs ?? []) {
			if (!doc.archived) commands.push({ id: `doc:${doc.id}`, section: "Docs", title: doc.title || "Untitled", hint: "Doc", keywords: "doc document page", run: () => void goto(libraryHref(base, doc.sheetId, { doc: doc.id })) });
		}
		for (const row of library?.prototypes ?? []) {
			if (!row.archived) commands.push({ id: `prototype:${row.id}`, section: "Prototypes", title: row.title, hint: "Prototype", keywords: "prototype screens design", run: () => void goto(prototypeHref(base, row.sheetId, row.id)) });
		}
		for (const canvas of session.sheets?.canvases ?? []) {
			if (canvas.id) commands.push({ id: `canvas:${canvas.id}`, section: "Sheets", title: tabName(canvas), hint: "Sheet", keywords: "canvas sheet", run: () => void goto(tabHref(base, canvas.id)) });
		}

		// ── The chats of the project on screen ─────────────────────────
		const open = session.openContainerDto;
		if (open) {
			const tabs = session.chats.tabs(open.id);
			for (const chat of tabs.chats) {
				commands.push({ id: `chat:${chat.id}`, section: "Chats", title: chat.title || "Chat", hint: open.title, keywords: "chat conversation", run: () => tabs.select(chat.id) });
			}
		}

		// ── Blocks of the workspace canvas ─────────────────────────────
		for (const { block, title: name } of session.canvasBlocks ?? []) {
			const title = titled(block, name);
			if (title) commands.push({ id: `block:${block.id}`, section: "Blocks", title, hint: block.type.charAt(0).toUpperCase() + block.type.slice(1), keywords: `block ${block.type}`, run: () => session.showOnCanvas(block.id) });
		}

		// ── Settings ───────────────────────────────────────────────────
		for (const tab of SETTINGS_TABS) {
			commands.push({ id: `settings:${tab.value}`, section: "Settings", title: `Workspace settings: ${tab.label}`, keywords: "workspace settings", run: () => void openSettings(tab.value) });
		}
		if (this.context.orgAdmin()) {
			for (const page of SETTINGS_SECTIONS) {
				commands.push({ id: `org-settings:${page.id}`, section: "Settings", title: `Organization settings: ${page.label}`, keywords: "organization org settings", run: () => void openOrgSettings(page.id) });
			}
		}
		for (const page of ACCOUNT_SECTIONS) {
			commands.push({ id: `account:${page.id}`, section: "Settings", title: `Account settings: ${page.label}`, keywords: "account profile", run: () => void openAccount(page.id) });
		}
		commands.push({ id: "runners", section: "Settings", title: "Computers", keywords: "organization machines runners hosting apps domain", run: () => void goto(`/${orgSlug}/runners`) });

		// ── Actions ────────────────────────────────────────────────────
		const action = (id: string, title: string, run: () => void, extra: Partial<PaletteCommand> = {}) => commands.push({ id: `action:${id}`, section: "Actions", title, suggested: true, icon: ACTION_ICON[id], run, ...extra });
		// Rows selected in Files: what its selection bar does with them (Add to a chat…, Add to a project…).
		const list = filesOnScreen.list;
		if (list?.picked.length) {
			const said = (n: number) => (n === 1 ? "the selected file" : `the ${n} selected files`);
			const chat = list.offers("chat");
			const project = list.offers("project");
			if (chat) action("selection-chat", `Add ${said(chat)} to the chat`, () => list.askFromPalette("chat"), { hint: "Selection", icon: "at", keywords: "selection selected files chat context" });
			if (project) action("selection-project", `Add ${said(project)} to a project`, () => list.askFromPalette("project"), { hint: "Selection", icon: "layers", keywords: "selection selected files project attach" });
		}
		if (session.canEdit) {
			action("new-note", "New note", () => session.addNote(), { keywords: "add block canvas" });
			action("create-spec", "Write spec", () => this.#createSpec(session), { keywords: "create new project" });
		}
		action("connect-repo", "Connect repository", () => void openConnectRepos(), { keywords: "github git repo" });
		action("new-workspace", "Create workspace", () => this.context.newWorkspace());
		action("share", "Share workspace", () => this.context.share(), { keywords: "invite people access" });
		if (this.context.canTerminal()) action("terminal", "Open terminal", () => session.openTerminal(), { keywords: "shell console" });
		const layout = session.layout;
		action("new-project", "New project", () => session.work?.open(), { keywords: "start work create task" });
		action("sidebar", layout.sidebarOpen ? "Hide sidebar" : "Show sidebar", () => layout.toggleSidebar(), { keywords: "projects resources panel left", suggested: false });
		action("chat", layout.chat !== "minimised" ? "Put away chat" : "Open chat", () => layout.toggleChat(), { keywords: "agent panel right", suggested: false });
		action("home", "Go to Home", () => void goto(base), { keywords: "home start pick up", suggested: false });
		action("projects", "Go to projects", () => void goto(`${base}/projects`), { keywords: "projects containers work all", suggested: false });
		action("canvas", "Go to the canvas", () => void goto(session.workspaceHref?.startsWith(base) ? session.workspaceHref : mainCanvasHref(base)), { keywords: "canvas sheet", suggested: false });
		action("repositories", "Go to repositories", () => void goto(`${base}/repos`), { keywords: "repos manage github", suggested: false });
		action("insights", "Go to insights", () => void goto(`${base}/insights`), { keywords: "insights boards stats", suggested: false });
		action("apps", "Go to apps", () => void goto(`${base}/apps`), { keywords: "apps running ports", suggested: false });
		action("history", "Go to history", () => void goto(`${base}/history`), { keywords: "history commits revert saved", suggested: false });
		action("files", "Go to files", () => void goto(`${base}/files`), { keywords: "workspace files folder uploads", suggested: false });
		action("monitors", "Go to monitors", () => void goto(`${base}/monitors`), { keywords: "monitors flows checks uptime cron insights environments alerts", suggested: false });
		action("feedback-inbox", "Go to feedback", () => void goto(`${base}/feedback`), { keywords: "feedback inbox form ideas problems requests", suggested: false });
		action("shortcuts", "Keyboard shortcuts", () => void goto(HOTKEYS_DOCS), { keywords: "hotkeys keys help", suggested: false });
		action("signout", "Sign out", () => this.context.signOut(), { keywords: "log out logout", suggested: false });
		return commands;
	}

	/** Organisation pages: open a workspace, go to a settings page, create a workspace, sign out. */
	#orgCommands(orgSlug: string): PaletteCommand[] {
		const commands: PaletteCommand[] = [];
		(this.context.workspaces?.() ?? []).forEach((ws, i) => {
			commands.push({ id: `workspace:${ws.id}`, section: "Workspaces", title: ws.name, hint: ws.runner?.name, keywords: "workspace open", suggested: i < RECENT_PROJECTS, run: () => void goto(`/${orgSlug}/w/${ws.slug}`) });
		});
		if (this.context.orgAdmin()) {
			for (const page of SETTINGS_SECTIONS) {
				commands.push({ id: `org-settings:${page.id}`, section: "Settings", title: `Organisation settings: ${page.label}`, keywords: "organization org settings", run: () => void openOrgSettings(page.id) });
			}
		}
		for (const page of ACCOUNT_SECTIONS) {
			commands.push({ id: `account:${page.id}`, section: "Settings", title: `Account settings: ${page.label}`, keywords: "account profile", run: () => void openAccount(page.id) });
		}
		commands.push({ id: "runners", section: "Settings", title: "Computers", keywords: "organization machines runners hosting apps domain", run: () => void goto(`/${orgSlug}/runners`) });
		commands.push({ id: "action:new-workspace", section: "Actions", title: "Create workspace", suggested: true, run: () => this.context.newWorkspace() });
		commands.push({ id: "action:shortcuts", section: "Actions", title: "Keyboard shortcuts", keywords: "hotkeys keys help", run: () => void goto(HOTKEYS_DOCS) });
		commands.push({ id: "action:signout", section: "Actions", title: "Sign out", keywords: "log out logout", run: () => this.context.signOut() });
		return commands;
	}

	/** "Write spec": the work composer, with a spec first; what is selected on a board goes along as context. */
	#createSpec(session: WorkspaceSession): void {
		session.work?.start({ mode: "work", specFirst: true, refs: selectionRefs(session) });
	}
}

/** `sections` with `action` last among its actions. */
function withAction(sections: PaletteSection[], action: PaletteCommand): PaletteSection[] {
	const actions = sections.find((section) => section.section === "Actions");
	return actions ? sections.map((section) => (section === actions ? { ...section, items: [...section.items, action] } : section)) : [...sections, { section: "Actions", items: [action] }];
}

/** What a block is found by, or null for one without a title of its own (an empty note, a placeholder). */
function titled(block: Block, title: string): string | null {
	if (block.type === "setup" || (block.type === "mirror" && block.hidden)) return null;
	const name = title.trim();
	if (block.type === "note" && name === "Note" && !block.title.trim()) return null;
	return name || null;
}
