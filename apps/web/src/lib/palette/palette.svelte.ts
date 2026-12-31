/**
 * The command palette of an open workspace (⌘K / Ctrl+K, the sidebar's search icon): one search over its projects,
 * docs, sheets, prototypes, the chats of its projects, the blocks of its canvas, the settings pages and the quick
 * actions. It searches only what this tab already has. The workspace layout owns one and `attach`es it to the global
 * palette (F40, `#lib/commands`): its rows go in the global search mode, and `show()` opens the global palette.
 */
import type { GlobalPalette } from "#lib/commands/palette.svelte.ts";
import { openAccount } from "#lib/account/tabs.ts";
import { goto } from "$app/navigation";
import type { Block } from "@yard/shared/canvas";
import { openConnectRepos } from "#lib/repos/connect.ts";
import { ACCOUNT_SECTIONS, SETTINGS_SECTIONS } from "#lib/format/settings-sections.ts";
import type { WorkspaceDto, WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { openOrgSettings } from "#lib/org-settings/tabs.ts";
import { openSettings, SETTINGS_TABS } from "#lib/settings/tabs.ts";
import { libraryHref, mainCanvasHref, prototypeHref } from "#lib/workspace/places.ts";
import { projectNeed } from "#lib/workspace/home-lists.ts";
import { projectStatus } from "#lib/workspace/project-groups.ts";
import { filesOnScreen } from "#lib/files/files-list.svelte.ts";
import { formatKeys, KEYS } from "#lib/hotkey-match.ts";
import type { IconName } from "@yard/shared/ui";
import { countKinds, flatten, kindOf, PALETTE_CHIPS, parseScope, rank, type PaletteCommand, type PaletteKind, type PaletteScope, type PaletteSection } from "./rank.ts";
import { EntitySearch, resultKind } from "#lib/search/search.svelte.ts";
import { entityHref } from "@yard/shared/entity";
import type { ActiveMod } from "@yard/shared/contract";
import type { FeatureKey } from "@yard/shared/mod";
import type { WorkRef } from "@yard/shared/ui";
import type { NavRow } from "#lib/workspace/mod-nav.ts";
import { api, unwrap } from "#lib/api.ts";
import { rankFiles } from "#lib/code/search.ts";
import { runModAction } from "#lib/everything/selection.ts";
import { tray } from "#lib/everything/tray.svelte.ts";
import { copyText } from "#lib/format/nav.ts";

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
	history: "history",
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
	/** The mods that are on here: their own rows and actions (the Mods chip). */
	mods?: () => ActiveMod[];
	/** Yard's features whose mod is off here (plan 05): their doc and prototype rows go. */
	featuresOff?: () => ReadonlySet<FeatureKey>;
	/** The mods' nav rows (`mod.json` `nav`): one "Go to" row each. */
	nav?: () => readonly NavRow[];
	/** Inspect mode (⌥I): which mod fills each part of the page. */
	inspect?: () => { on: boolean; toggle: () => void };
}

/** Rows of one kind that are a switchable feature's (spec D5): calendar entries go with Calendar. */
const KIND_FEATURE: Partial<Record<string, FeatureKey>> = { "calendar-entry": "calendar" };
const commandFeature = (id: string): FeatureKey | undefined => KIND_FEATURE[id.slice(0, id.indexOf(":"))];

/** At most this many files by name while searching (workspace files, uploads, project folders). */
const FILE_ROWS = 12;
/** What a server result is under the chips. */
const RESULT_KIND: Partial<Record<string, PaletteKind>> = { file: "file", project: "project", pr: "project", "conversation-message": "chat", comment: "chat" };

/** How many projects are suggested before anything is typed. */
const RECENT_PROJECTS = 5;
export const HOTKEYS_DOCS = "/docs/reference/hotkeys";
/** Rows in the global palette while nothing is typed (the suggested ones), and while searching. */
const IDLE_ROWS = 8;
const SEARCH_ROWS = 30;

export class CommandPalette {
	open = $state(false);
	query = $state("");
	/** The row the selection is on, in the order the rows are shown. */
	selected = $state(0);
	/** The chip that is on; a `/` prefix in the query wins over it. */
	scope = $state<PaletteScope>("all");
	/** ⌥↵: the row whose actions are listed instead of the results. */
	actionsFor = $state.raw<PaletteCommand | null>(null);
	/** The workspace's own files (uploads and project folders among them), listed when the palette opens. */
	#files = $state.raw<string[] | null>(null);
	#people = $state.raw<{ id: string; name: string }[] | null>(null);

	/** The server's results for what is typed: they arrive after the palette's own and go under them. */
	readonly server: EntitySearch;

	constructor(private readonly context: PaletteContext) {
		this.server = new EntitySearch(
			() => context.session()?.workspace?.id,
			() => context.session()?.user?.id,
		);
	}

	readonly commands: PaletteCommand[] = $derived.by(() => [...this.#build(), ...this.#lists()].map((command) => (command.icon ? command : { ...command, icon: ACTION_ICON[command.id.replace(/^action:/, "")] ?? SECTION_ICON[command.section] })));
	/** The query without its `/` prefix, and the chip it names (or the one that is on). */
	readonly parsed: { scope: PaletteScope; text: string } = $derived.by(() => {
		const { scope, rest } = parseScope(this.query);
		return { scope: scope ?? this.scope, text: rest };
	});
	/** The workspace's files whose name matches what is typed: a few, best first. */
	readonly #fileRows: PaletteCommand[] = $derived.by(() => {
		const session = this.context.session();
		const workspace = session?.workspace;
		const text = this.parsed.text.trim();
		if (!workspace || !text || !this.#files) return [];
		const base = `/${this.context.orgSlug()}/w/${workspace.slug}`;
		return rankFiles(this.#files, text, FILE_ROWS).map((path) => {
			const name = path.split("/").pop() || path;
			const href = `${base}/everything?path=${encodeURIComponent(path)}`;
			// Found by name: the title is the name, so the row is listed whatever folder it is in.
			return { id: `file:${path}`, section: "Files", kind: "file" as const, title: name, hint: path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "Workspace", icon: path.startsWith("uploads/") ? "image" : "file", keywords: path, href, ref: { kind: "file", id: path, label: name } as WorkRef, run: () => void goto(href) };
		});
	});
	/** Each chip with how many rows match. */
	readonly chips: { id: string; label: string; count: number }[] = $derived.by(() => {
		if (!this.context.session()?.workspace) return [];
		const counts = countKinds([...this.commands, ...this.#fileRows, ...this.#everywhere], this.parsed.text);
		return PALETTE_CHIPS.map((chip) => ({ ...chip, count: counts[chip.id] }));
	});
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
				const href = entityHref(result.ref, base, { projectSlug: slugOf });
				return { id: `found:${result.ref}`, section: "Everywhere", kind: RESULT_KIND[result.kind] ?? (result.kind.includes(".") ? "mod" : "doc"), title: result.title || "Untitled", hint: result.snippet?.replace(/[«»]/g, "") ?? kind.label, icon: kind.icon, href, run: () => void goto(href) };
			});
	});
	readonly sections: PaletteSection[] = $derived.by(() => {
		if (this.actionsFor) return [{ section: this.actionsFor.title, items: this.#actionsOf(this.actionsFor) }];
		const { scope, text } = this.parsed;
		const keep = (command: PaletteCommand) => scope === "all" || kindOf(command) === scope;
		let ranked = rank([...this.commands, ...this.#fileRows].filter(keep), text, { openProject: this.context.session()?.openContainerDto?.id ?? null });
		const everywhere = this.#everywhere.filter(keep);
		if (everywhere.length) ranked = [...ranked, { section: "Everywhere", items: everywhere }];
		if (scope !== "all" && scope !== "action") return ranked;
		if (this.canAct) {
			const all: PaletteCommand = { id: "action:search-everything", section: "Actions", title: `Search everything for ${text.trim()}`, icon: "search", run: () => this.#searchEverything() };
			ranked = withAction(ranked, all);
		}
		if (!this.#canStart) return ranked;
		return withAction(ranked, { id: "action:start-about", section: "Actions", title: `Start a project about ${text.trim()}`, icon: "plus", run: () => this.#startAbout() });
	});
	readonly rows: PaletteCommand[] = $derived(flatten(this.sections));

	#global: GlobalPalette | null = null;

	/** Its rows in the global palette's search mode, until the returned function is called. */
	attach(global: GlobalPalette): () => void {
		this.#global = global;
		const off = global.addSource({
			id: "here",
			opened: () => this.#reset(),
			query: (q) => this.search(q),
			rows: () =>
				this.rows.slice(0, this.query.trim() ? SEARCH_ROWS : IDLE_ROWS).map((c) => ({
					id: c.id,
					label: c.title,
					icon: c.icon,
					type: c.hint,
					shortcut: c.shortcut,
					group: c.section,
					run: ({ newTab }) => {
						if (newTab && c.href) window.open(c.href, "_blank", "noopener");
						else c.run();
					},
				})),
		});
		return () => {
			off();
			if (this.#global === global) this.#global = null;
		};
	}

	/** Opens the palette: the global one once attached. */
	show(): void {
		if (this.#global) return this.#global.show("search");
		this.#reset();
		this.open = true;
	}

	#reset(): void {
		this.query = "";
		this.server.set("");
		this.selected = 0;
		this.scope = "all";
		this.actionsFor = null;
		void this.#loadLists();
	}

	/** The workspace's files and people, for the Files and People chips: asked for each time the palette opens. */
	async #loadLists(): Promise<void> {
		const ws = this.context.session()?.workspace?.id;
		if (!ws) return;
		const [files, share] = await Promise.all([
			unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws }, query: { scope: "workspace" } } })).catch(() => null),
			unwrap(api.GET("/v1/workspaces/{ws}/share", { params: { path: { ws } } })).catch(() => null),
		]);
		if (files) this.#files = files.files.filter((path) => !path.startsWith(".") && !path.includes("/."));
		if (share) this.#people = share.members.filter((member) => member.role !== null).map((member) => ({ id: member.userId, name: member.name }));
	}

	/** The rows of people and mods (built apart: they come from what `#loadLists` and the mod loader read). */
	#lists(): PaletteCommand[] {
		const session = this.context.session();
		const workspace = session?.workspace;
		if (!session || !workspace) return [];
		const base = `/${this.context.orgSlug()}/w/${workspace.slug}`;
		const rows: PaletteCommand[] = [];
		for (const person of this.#people ?? []) {
			const first = person.name.split(" ")[0] ?? person.name;
			rows.push({ id: `person:${person.id}`, section: "People", kind: "person", title: person.name, hint: "What they made", icon: "user", keywords: "person member people", href: `${base}/everything?person=${encodeURIComponent(first)}`, run: () => void goto(`${base}/everything?person=${encodeURIComponent(first)}`) });
		}
		for (const mod of this.context.mods?.() ?? []) {
			rows.push({ id: `mod:${mod.id}`, section: "Mods", kind: "mod", title: mod.name, hint: `Mod ${mod.version}`, icon: "puzzle", keywords: "mod extension", href: `${base}/mods/${mod.id}`, run: () => void goto(`${base}/mods/${mod.id}`) });
			for (const action of mod.actions) {
				// One without inputs that only reads runs from here; one that needs some, or writes (a person confirms
				// it in the mod's view first, and the API wants that approval), opens its mod's page.
				const bare = Object.keys(action.params ?? {}).length === 0 && !action.for && !action.write;
				rows.push({ id: `mod-action:${action.name}`, section: "Mods", kind: "mod", title: action.label, hint: mod.name, icon: "play", keywords: `${action.description} ${action.name}`, run: () => (bare ? void this.#runMod(action.name, action.label) : void goto(`${base}/mods/${mod.id}`)) });
			}
		}
		return rows;
	}

	async #runMod(name: string, label: string): Promise<void> {
		const session = this.context.session();
		const ws = session?.workspace?.id;
		if (!session || !ws) return;
		const result = await runModAction(ws, name, [], session.openContainerDto?.id);
		session.toast(result.ok ? `${label}: done` : `${label}: ${result.error ?? "it failed"}`, result.ok ? "default" : "error");
	}

	/** ⌥↵ on a row: what can be done with it. */
	#actionsOf(command: PaletteCommand): PaletteCommand[] {
		const section = command.title;
		const items: PaletteCommand[] = [{ id: "row:open", section, title: "Open", icon: "external-link", run: () => command.run() }];
		const href = command.href;
		if (href) items.push({ id: "row:beside", section, title: "Open in a new pane", icon: "layout-grid", run: () => openBeside(href) });
		const ref = command.ref;
		if (ref) {
			items.push({ id: "row:chat", section, title: "Add to chat", icon: "at-sign", run: () => this.context.session()?.work?.open([ref]) });
			items.push({ id: "row:project", section, title: "Start a project with it", icon: "play", run: () => this.context.session()?.work?.start({ mode: "work", refs: [ref] }) });
		}
		if (href || ref) items.push({ id: "row:tray", section, title: "Add to the tray", icon: "inbox", run: () => tray.add([{ kind: ref?.kind ?? kindOf(command), id: ref?.id ?? command.id, label: command.title, href, icon: command.icon, ref: ref ?? null }]) });
		if (href) items.push({ id: "row:copy", section, title: "Copy link", icon: "pin", run: () => void copyText(new URL(href, location.origin).href) });
		return items;
	}

	/** A chip was pressed: only that kind is listed. */
	setScope(scope: string): void {
		this.scope = scope as PaletteScope;
		// A `/` prefix would win over the chip: it goes.
		const { scope: typed, rest } = parseScope(this.query);
		if (typed) this.search(rest);
		this.selected = 0;
	}

	/** ⌘↵ on a row: it opens in a new pane (a new browser tab until panes take addresses); a row without one runs. */
	beside(index = this.selected): void {
		const command = this.rows[index];
		if (!command) return;
		this.close();
		if (command.href) openBeside(command.href);
		else command.run();
	}

	/** ⇥ on a row: it goes to the chat as context; the palette stays open for more. */
	addToChat(index = this.selected): void {
		const command = this.rows[index];
		const session = this.context.session();
		if (!command?.ref || !session?.work) return;
		session.work.add(command.ref);
		session.toast(`${command.title} added to the chat`);
	}

	/** ⌥↵ on a row: its actions are listed instead of the results. */
	showActions(index = this.selected): void {
		const command = this.rows[index];
		if (!command || command.id.startsWith("row:")) return;
		this.actionsFor = command;
		this.selected = 0;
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
		this.actionsFor = null;
		if (this.context.session()?.workspace) this.server.set(parseScope(query).rest);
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
		if (workspace) void goto(`/${this.context.orgSlug()}/w/${workspace.slug}/everything?q=${encodeURIComponent(this.parsed.text.trim())}`);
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
			const ref: WorkRef = { kind: "project", id: container.id, label: container.title };
			commands.push({ id: `project:${container.id}`, section: "Projects", title: container.title, hint: state, keywords: `project ${container.slug}`, suggested: i < RECENT_PROJECTS, at: container.updatedAt, project: container.id, href: session.containerHref(container.slug), ref, run: () => session.openContainer(container.id, container.slug) });
		});
		for (const container of session.containerState?.closed ?? []) {
			const ref: WorkRef = { kind: "project", id: container.id, label: container.title };
			commands.push({ id: `project:${container.id}`, section: "Projects", title: container.title, hint: "Closed", keywords: "project closed", at: container.updatedAt, project: container.id, href: session.containerHref(container.slug), ref, run: () => session.openContainer(container.id, container.slug) });
		}

		// ── Docs, prototypes, sheets ───────────────────────────────────
		const library = session.sheets?.library;
		for (const doc of library?.docs ?? []) {
			if (doc.archived) continue;
			const href = libraryHref(base, doc.sheetId, { doc: doc.id });
			commands.push({ id: `doc:${doc.id}`, section: "Docs", title: doc.title || "Untitled", hint: "Doc", keywords: "doc document page", href, ref: { kind: "doc", id: doc.id, label: doc.title || "Untitled" }, run: () => void goto(href) });
		}
		for (const row of library?.prototypes ?? []) {
			if (row.archived) continue;
			const href = prototypeHref(base, row.sheetId, row.id);
			commands.push({ id: `prototype:${row.id}`, section: "Prototypes", title: row.title, hint: "Prototype", keywords: "prototype screens design", href, ref: { kind: "prototype", id: row.id, label: row.title }, run: () => void goto(href) });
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
			if (chat) action("selection-chat", `Add ${said(chat)} to the chat`, () => list.askFromPalette("chat"), { hint: "Selection", icon: "at-sign", keywords: "selection selected files chat context" });
			if (project) action("selection-project", `Add ${said(project)} to a project`, () => list.askFromPalette("project"), { hint: "Selection", icon: "layers", keywords: "selection selected files project attach" });
		}
		if (session.canEdit) {
			action("new-note", "New note", () => session.addNote(), { keywords: "add block canvas" });
			action("create-spec", "Write spec", () => void this.#createSpec(session), { keywords: "create new project" });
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
		action("history", "Go to history", () => void goto(`${base}/history`), { keywords: "history commits revert saved", suggested: false });
		// The mods' own places: whatever their `nav` rows name, with their icons and words.
		for (const row of this.context.nav?.() ?? []) {
			action(`nav:${row.key}`, `Go to ${row.label}`, () => void goto(row.href), { icon: row.icon, keywords: [row.label.toLowerCase(), ...row.keywords].join(" "), suggested: false });
		}
		const inspecting = this.context.inspect?.();
		if (inspecting) action("inspect", inspecting.on ? "Leave Inspect" : "Inspect: which mod fills each part of the page", () => inspecting.toggle(), { icon: "puzzle", hint: formatKeys(KEYS.inspect), keywords: "inspect mods slots layout customize outline", suggested: false });
		action("shortcuts", "Keyboard shortcuts", () => void goto(HOTKEYS_DOCS), { keywords: "hotkeys keys help", suggested: false });
		action("signout", "Sign out", () => this.context.signOut(), { keywords: "log out logout", suggested: false });
		const off = this.context.featuresOff?.() ?? new Set<FeatureKey>();
		return off.size ? commands.filter((command) => !off.has(commandFeature(command.id) as FeatureKey)) : commands;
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
	async #createSpec(session: WorkspaceSession): Promise<void> {
		// Loaded here, not with the palette: the canvas's helpers bring the editor's schema.
		const { selectionRefs } = await import("#lib/workspace/context-ref.ts");
		session.work?.start({ mode: "work", specFirst: true, refs: selectionRefs(session) });
	}
}

/** Opens an address in a new pane: a new browser tab, until panes open addresses (plan 9). */
function openBeside(href: string): void {
	window.open(href, "_blank", "noopener");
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
