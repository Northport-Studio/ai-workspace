/**
 * The command palette of an open workspace (⌘K / Ctrl+K): one search over its projects, the blocks of its canvas, the
 * settings pages and the quick actions. It searches only what this tab already has. The workspace layout owns one and
 * draws it with the shared `CommandPalette`.
 */
import { openAccount } from "#lib/account/tabs.ts";
import { goto } from "$app/navigation";
import { selectionRefs, workRef } from "#lib/workspace/context-ref.ts";
import type { Block } from "@yard/shared/canvas";
import { openConnectRepos } from "#lib/repos/connect.ts";
import { ACCOUNT_SECTIONS, SETTINGS_SECTIONS } from "#lib/state/settings-sections.ts";
import type { WorkspaceDto, WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { openOrgSettings } from "#lib/org-settings/tabs.ts";
import { openSettings, SETTINGS_TABS } from "#lib/settings/tabs.ts";
import { tabName } from "#lib/state/sheets.svelte.ts";
import { tabHref } from "#lib/workspace/places.ts";
import { flatten, rank, type PaletteCommand, type PaletteSection } from "./rank.ts";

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

	constructor(private readonly context: PaletteContext) {}

	readonly commands: PaletteCommand[] = $derived.by(() => this.#build());
	readonly sections: PaletteSection[] = $derived(rank(this.commands, this.query));
	readonly rows: PaletteCommand[] = $derived(flatten(this.sections));

	show(): void {
		this.query = "";
		this.selected = 0;
		this.open = true;
	}

	close(): void {
		this.open = false;
	}

	toggle(): void {
		if (this.open) this.close();
		else this.show();
	}

	search(query: string): void {
		this.query = query;
		this.selected = 0;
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

	#build(): PaletteCommand[] {
		const session = this.context.session();
		const orgSlug = this.context.orgSlug();
		const workspace = session?.workspace;
		if (!session || !workspace) return this.#orgCommands(orgSlug);
		const base = `/${orgSlug}/w/${workspace.slug}`;
		const commands: PaletteCommand[] = [];

		// ── Projects ───────────────────────────────────────────────────
		session.containers.forEach((container, i) => {
			commands.push({ id: `project:${container.id}`, section: "Projects", title: container.title, hint: container.slug, keywords: "project", suggested: i < RECENT_PROJECTS, run: () => session.openContainer(container.id, container.slug) });
		});
		for (const container of session.containerState?.closed ?? []) {
			commands.push({ id: `project:${container.id}`, section: "Projects", title: container.title, hint: "closed", keywords: "project closed", run: () => session.openContainer(container.id, container.slug) });
		}

		// ── Boards ─────────────────────────────────────────────────────
		const sheets = session.sheets;
		for (const board of sheets?.boards ?? []) {
			const tabs = sheets!.tabsOf(board.id);
			commands.push({ id: `board:${board.id}`, section: "Boards", title: board.name, hint: tabs.length > 1 ? `${tabs.length} tabs` : "board", keywords: "board canvas", run: () => void goto(tabHref(base, tabs[0]?.id ?? null)) });
			// A board with several tabs: each tab is a place of its own.
			if (tabs.length > 1) for (const tab of tabs) commands.push({ id: `tab:${tab.id ?? "first"}`, section: "Boards", title: `${board.name}: ${tabName(tab)}`, hint: "tab", keywords: "board tab sheet", run: () => void goto(tabHref(base, tab.id)) });
		}

		// ── Blocks of the workspace canvas ─────────────────────────────
		for (const { block, title: name } of session.canvasBlocks ?? []) {
			const title = titled(block, name);
			if (title) commands.push({ id: `block:${block.id}`, section: "Blocks", title, hint: block.type, keywords: `block ${block.type}`, run: () => session.showOnCanvas(block.id) });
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
		commands.push({ id: "runners", section: "Settings", title: "Runners", keywords: "organization machines hosting apps domain", run: () => void goto(`/${orgSlug}/runners`) });

		// ── Actions ────────────────────────────────────────────────────
		const action = (id: string, title: string, run: () => void, extra: Partial<PaletteCommand> = {}) => commands.push({ id: `action:${id}`, section: "Actions", title, suggested: true, run, ...extra });
		if (session.canEdit) {
			action("new-note", "New note", () => session.addNote(), { keywords: "add block canvas" });
			action("new-tree", "New tree", () => void session.addTree(), { keywords: "add block canvas outline hierarchy mind map", suggested: false });
			action("create-spec", "Write spec", () => this.#createSpec(session), { keywords: "create new project" });
		}
		action("connect-repo", "Connect repository", () => void openConnectRepos(), { keywords: "github git repo" });
		action("new-workspace", "Create workspace", () => this.context.newWorkspace());
		action("share", "Share workspace", () => this.context.share(), { keywords: "invite people access" });
		if (this.context.canTerminal()) action("terminal", "Open terminal", () => session.openTerminal(), { keywords: "shell console" });
		const layout = session.layout;
		action("sidebar", layout.sidebarOpen ? "Collapse sidebar" : "Show sidebar", () => layout.toggleSidebar(), { keywords: "places boards projects panel left", suggested: false });
		action("chat", layout.chat !== "minimised" ? "Minimise chat" : "Open chat", () => layout.toggleChat(), { keywords: "agent panel right", suggested: false });
		action("projects", "Go to projects", () => void goto(`${base}/projects`), { keywords: "projects containers work all", suggested: false });
		action("pinned", "Go to Pinned", () => void goto(`${base}/pinned`), { keywords: "pins context always", suggested: false });
		action("canvas", "Go to the board", () => void goto(session.workspaceHref?.startsWith(base) ? session.workspaceHref : base), { keywords: "home canvas", suggested: false });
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
		commands.push({ id: "runners", section: "Settings", title: "Runners", keywords: "organization machines hosting apps domain", run: () => void goto(`/${orgSlug}/runners`) });
		commands.push({ id: "action:new-workspace", section: "Actions", title: "Create workspace", suggested: true, run: () => this.context.newWorkspace() });
		commands.push({ id: "action:shortcuts", section: "Actions", title: "Keyboard shortcuts", keywords: "hotkeys keys help", run: () => void goto(HOTKEYS_DOCS) });
		commands.push({ id: "action:signout", section: "Actions", title: "Sign out", keywords: "log out logout", run: () => this.context.signOut() });
		return commands;
	}

	/** "Write spec": the work composer, with a spec first; what is selected on a board goes along as context. */
	#createSpec(session: WorkspaceSession): void {
		session.work?.start({ mode: "work", specFirst: true, refs: selectionRefs(session).map((ref) => workRef(ref)) });
	}
}

/** What a block is found by, or null for one without a title of its own (an empty note, a placeholder). */
function titled(block: Block, title: string): string | null {
	if (block.type === "setup" || (block.type === "mirror" && block.hidden)) return null;
	const name = title.trim();
	if (block.type === "note" && name === "Note" && !block.title.trim()) return null;
	return name || null;
}
