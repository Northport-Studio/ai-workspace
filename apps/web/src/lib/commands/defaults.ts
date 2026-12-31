/**
 * The shell's commands and their keys (F plan §2.2, "Shell shortcuts"): the one table every key of the shell is
 * chosen in. A command here does nothing until something on the page provides it (`commands.provide(id, run)`):
 * the palette provides the palette's, the pane area its tab commands, the bottom panel its toggle. Until then its
 * key passes through to whatever else wants it, and the palette and the `?` sheet leave it out.
 */
import type { IconName } from "@yard/shared/ui";
import { KEYS } from "#lib/hotkey-match.ts";

/** The menus of the menu bar (§2.2 MenuBar): every command sits in one. */
export type MenuName = "Yard" | "File" | "Edit" | "View" | "Go" | "Item" | "Agent" | "Run" | "Window" | "Help";

export interface CommandSpec {
	id: string;
	title: string;
	/** The sheet's heading and the palette's group. */
	group: string;
	/** The first is shown; the rest are aliases. Sequences are two keys with a space (`G I`). */
	keys?: string[];
	/** Context clause (`keys.ts` `evalWhen`). `typing` is true while a text field has the keyboard. */
	when?: string;
	/** Applies while typing too (the palette keys). */
	whileTyping?: boolean;
	/**
	 * Heard after the page's own listeners (the bubble phase), and only when none of them took the key
	 * (`defaultPrevented` counts as typing): a canvas's keys, which a focused menu or editor keeps first. A handler
	 * that answers `false` passes the key on to the next late command that matches it. Single combinations only.
	 */
	late?: boolean;
	/** Means something only as a key press (Hold to pan, Nudge): on the `?` sheet, not in the palette or the menus. */
	keyOnly?: boolean;
	/** Left off the sheet and the palette (an alias of another command). */
	hidden?: boolean;
	menu?: MenuName;
	icon?: IconName;
	/** Words the palette also finds it by. */
	keywords?: string;
}

const go = (letter: string, app: string, title: string, icon: IconName, extra?: string): CommandSpec => ({
	id: `go.${app}`,
	title: `Go to ${title}`,
	group: "Go to",
	keys: [`G ${letter}`],
	when: "org",
	menu: "Go",
	icon,
	keywords: extra,
});

/** The canvas's commands, in the order a key press tries them (the newest, last, first). */
function canvasCommands(): CommandSpec[] {
	const canvas = (spec: Omit<CommandSpec, "group" | "when" | "late"> & { group?: string }): CommandSpec => ({ group: "Canvas", when: "canvas", late: true, ...spec });
	return [
		// A focused editor claims Escape for itself, and it must still get out. It only looks, never takes the key.
		canvas({ id: "canvas.escape", title: "Close the open block, or clear the selection", keys: [KEYS.deselect], whileTyping: true, keyOnly: true }),
		canvas({ id: "canvas.selectAll", title: "Select all", keys: [KEYS.selectAll], icon: "square-dashed" }),
		canvas({ id: "canvas.undo", title: "Undo on the board", keys: [KEYS.undo], icon: "undo-2" }),
		canvas({ id: "canvas.redo", title: "Redo on the board", keys: [KEYS.redo], icon: "redo-2" }),
		// Ctrl+Y off a Mac (the handler checks the Control key: ⌘Y is not a redo).
		canvas({ id: "canvas.redoCtrlY", title: "Redo", keys: ["Mod+Y"], hidden: true }),
		// The browser's own Ctrl+G is "find next".
		canvas({ id: "canvas.selectMode", title: "Select mode", keys: [KEYS.select], icon: "mouse-pointer-2" }),
		canvas({ id: "canvas.handMode", title: "Hand mode", keys: [KEYS.hand], icon: "hand" }),
		canvas({ id: "canvas.fit", title: "Fit everything in view", keys: [KEYS.fit], icon: "maximize-2" }),
		canvas({ id: "canvas.nearest", title: "Go to the nearest block", keys: [KEYS.nearest], icon: "crosshair" }),
		canvas({ id: "canvas.pan", title: "Hold to pan", keys: [KEYS.pan], keyOnly: true }),
		canvas({ id: "canvas.open", title: "Open the selected block", keys: [KEYS.open], keyOnly: true }),
		canvas({ id: "canvas.delete", title: "Delete the selection", keys: [KEYS.delete, "Backspace"], icon: "trash-2" }),
		canvas({
			id: "canvas.nudge",
			title: "Nudge (Shift: 10px)",
			keys: ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Shift+ArrowLeft", "Shift+ArrowRight", "Shift+ArrowUp", "Shift+ArrowDown"],
			keyOnly: true,
		}),
		canvas({ id: "canvas.add", title: "Add a block…", group: "Add", keys: [KEYS.addMenu], icon: "plus" }),
		canvas({ id: "canvas.addNote", title: "Add a note", group: "Add", keys: [KEYS.addNote], icon: "sticky-note" }),
		canvas({ id: "canvas.addRepo", title: "Add a repository…", group: "Add", keys: [KEYS.connectRepo], icon: "book-marked" }),
		canvas({ id: "canvas.upload", title: "Upload files", group: "Add", keys: [KEYS.upload], icon: "upload" }),
	];
}

export const DEFAULT_COMMANDS: CommandSpec[] = [
	// The palette (⌘K, ⌘P, ⌘⇧P). A terminal keeps its own Ctrl+K.
	{ id: "palette.search", title: "Search", group: "General", keys: ["Mod+K"], when: "!terminal", whileTyping: true, menu: "Go", icon: "search" },
	// Mod+P is the browser's print: taken over only while the app has focus; Print moves to the File menu.
	{ id: "palette.projects", title: "Switch project", group: "General", keys: ["Mod+P"], when: "org && !terminal", whileTyping: true, menu: "Go", icon: "layers", keywords: "scope" },
	// ⌘0 is All projects (the scope picker's own key); the pane's Actual size moved to ⌥⌘0.
	{ id: "scope.all", title: "All projects", group: "General", keys: ["Mod+0"], when: "org", menu: "Go", icon: "layout-grid", keywords: "scope every project org" },
	{ id: "palette.commands", title: "Command palette", group: "General", keys: ["Mod+Shift+P"], when: "!terminal", whileTyping: true, menu: "View", icon: "command" },
	{ id: "palette.files", title: "Go to file", group: "General", keys: ["Mod+O"], when: "project && !terminal", whileTyping: true, menu: "Go", icon: "file" },
	{ id: "files.search", title: "Search in files", group: "Files", keys: ["Mod+Shift+F"], when: "project && !terminal", whileTyping: true, menu: "Go", icon: "search" },
	{ id: "palette.people", title: "Go to person", group: "General", menu: "Go", icon: "user" },
	{ id: "palette.items", title: "Go to item", group: "General", menu: "Go", icon: "circle-dot" },
	{ id: "shortcuts", title: "Keyboard shortcuts", group: "General", keys: ["?"], menu: "Help", icon: "keyboard" },
	{ id: "file.print", title: "Print", group: "General", menu: "File", icon: "file-text" },
	{ id: "share", title: "Share", group: "General", menu: "File", icon: "share-2", keywords: "copy link" },
	{ id: "notifications.open", title: "Notifications", group: "General", menu: "Go", icon: "bell" },
	{ id: "run.location", title: "Choose where runs go", group: "General", menu: "Run", icon: "server", keywords: "computer machine runner cloud" },
	// A project's home (O53): ⌘R runs it on this computer (the browser's reload stays on the other pages); ⌥⌘R on the
	// org's box (⇧⌘R is View raw). By the physical key: ⌥R types a sign on a Mac.
	{ id: "run.local", title: "Run locally", group: "Run", keys: ["Mod+R"], when: "project", menu: "Run", icon: "laptop", keywords: "start stop this computer" },
	{ id: "run.box", title: "Run on box", group: "Run", keys: ["Mod+Alt+KeyR"], when: "project", menu: "Run", icon: "server", keywords: "remote host" },
	{ id: "help.feedback", title: "Send feedback", group: "General", menu: "Help", icon: "megaphone" },
	{ id: "help.docs", title: "Docs", group: "General", menu: "Help", icon: "book-open" },
	// The Yard menu (shell spec §2): the app's own rows. Provided by the org's layout.
	{ id: "yard.machines", title: "Machines…", group: "General", when: "org", menu: "Yard", icon: "monitor", keywords: "computers runners boxes" },
	{ id: "org.invite", title: "Invite people", group: "General", when: "org", menu: "Yard", icon: "user-plus", keywords: "members team" },
	{ id: "auth.signOut", title: "Sign out", group: "General", menu: "Yard", icon: "log-out", keywords: "log out" },
	// ⇧⌘L as in the spec; also from a text field.
	{ id: "theme.toggle", title: "Switch light or dark", group: "View", keys: ["Mod+Shift+L"], whileTyping: true, menu: "View", icon: "contrast", keywords: "theme dark mode appearance" },
	// The Agent menu: about the page's item, drafted into Ask with it attached. ⌘⇧A a new agent (the spec's key).
	{ id: "agent.draftFix", title: "Draft a fix", group: "Objects", when: "org", menu: "Agent", icon: "bug", keywords: "agent fix" },
	{ id: "agent.failingTest", title: "Write a failing test", group: "Objects", when: "org", menu: "Agent", icon: "flask-conical", keywords: "agent test" },
	{ id: "agent.new", title: "New agent", group: "Objects", keys: ["Mod+Shift+A"], when: "org && !terminal", menu: "Agent", icon: "bot", keywords: "create agent" },
	{ id: "help.whatsNew", title: "What's new", group: "General", menu: "Help", icon: "gift", keywords: "changelog" },

	// Ask works from a text field too: ⌘J again closes the panel from its own composer (F39).
	{ id: "ask", title: "Ask", group: "Objects", keys: ["Mod+J", "Mod+Shift+J"], whileTyping: true, menu: "Agent", icon: "message-circle-question", keywords: "agent" },
	{ id: "chat.object", title: "Chat on this object", group: "Objects", keys: ["Mod+."], menu: "Item", icon: "message-square" },
	// Not ⌘⇧P (O5): that is the command palette.
	{ id: "project.new", title: "New project", group: "Objects", keys: ["Mod+Alt+N"], when: "org", menu: "File", icon: "box", keywords: "create project template repos" },
	// ⌘N reaches the page in the desktop app; a browser keeps it for a new window, and `C` does the same there.
	// Provided by the org's layout (`shell-commands.ts`): the app's own new page, else a new item.
	{ id: "compose", title: "New in this app", group: "Objects", keys: ["C", "Mod+N"], menu: "File", icon: "plus", keywords: "compose create" },
	{ id: "rename", title: "Rename", group: "Objects", keys: ["F2"], menu: "Edit", icon: "pencil" },
	{ id: "link.to", title: "Link to…", group: "Objects", keys: ["Mod+L"], menu: "Item", icon: "link", keywords: "relate connect" },
	{ id: "view.raw", title: "View raw", group: "Objects", keys: ["Alt+KeyR", "Mod+Shift+R"], menu: "View", icon: "file-code", keywords: "source file" },
	// Not inside text fields: a field's own undo stays.
	{ id: "undo", title: "Undo", group: "Edit", keys: ["Mod+Z"], menu: "Edit", icon: "undo-2" },
	{ id: "redo", title: "Redo", group: "Edit", keys: ["Mod+Shift+Z"], menu: "Edit", icon: "redo-2" },

	{ id: "sidebar.toggle", title: "Toggle sidebar", group: "View", keys: ["Mod+\\"], menu: "View", icon: "panel-left" },
	{ id: "panel.toggle", title: "Toggle right panel", group: "View", keys: ["Mod+Alt+B", "Mod+Shift+B"], menu: "View", icon: "panel-right" },
	{ id: "menubar.toggle", title: "Toggle menu bar", group: "View", menu: "View", icon: "layout-dashboard" },
	{ id: "bottom.toggle", title: "Toggle bottom panel", group: "View", keys: ["Ctrl+`"], whileTyping: true, menu: "View", icon: "square-terminal", keywords: "terminal output problems" },
	{ id: "bottom.terminal", title: "Show terminal", group: "View", menu: "View", icon: "terminal" },
	{ id: "bottom.output", title: "Show output", group: "View", menu: "View", icon: "scroll-text", keywords: "logs" },
	{ id: "bottom.problems", title: "Show problems", group: "View", menu: "View", icon: "circle-alert" },
	// By the physical key: ⌥I types a sign on a Mac.
	{ id: "inspect", title: "Inspect layer", group: "View", keys: ["Alt+KeyI"], menu: "View", icon: "scan-eye", keywords: "mods slots" },
	// Provided by the Inspect layer; it passes the key on while Inspect is off. Before the canvas's Escape in the
	// table, so the canvas's (which only looks) is heard first.
	{ id: "inspect.leave", title: "Leave Inspect", group: "View", keys: ["Escape"], late: true, whileTyping: true, hidden: true },

	// Panes and document tabs (F42).
	{ id: "pane.splitRight", title: "Split right", group: "Panes", menu: "Window", icon: "columns-2" },
	{ id: "pane.splitDown", title: "Split down", group: "Panes", menu: "Window", icon: "rows-2" },
	{ id: "pane.close", title: "Close pane", group: "Panes", menu: "Window", icon: "x" },
	{ id: "pane.closeTab", title: "Close tab", group: "Panes", menu: "Window", icon: "x" },
	{ id: "pane.reopen", title: "Reopen closed tab", group: "Panes", menu: "Window", icon: "history" },
	{ id: "pane.pin", title: "Pin tab", group: "Panes", keys: ["Mod+Alt+P"], menu: "Window", icon: "pin" },
	{ id: "pane.zoomIn", title: "Zoom in", group: "Panes", keys: ["Mod+="], menu: "View", icon: "zoom-in" },
	{ id: "pane.zoomOut", title: "Zoom out", group: "Panes", keys: ["Mod+-"], menu: "View", icon: "minus" },
	{ id: "pane.zoomReset", title: "Actual size", group: "Panes", keys: ["Mod+Alt+Digit0"], menu: "View", icon: "maximize-2" },
	{ id: "pane.reset", title: "Reset layout", group: "Panes", menu: "Window", icon: "layout-grid" },

	go("H", "home", "Home", "home"),
	go("I", "inbox", "Inbox", "inbox"),
	go("T", "items", "Items", "circle-dot", "issues tasks"),
	go("C", "chat", "Chat", "message-square"),
	go("D", "docs", "Docs", "file-text"),
	go("F", "files", "Files", "folder"),
	go("R", "runs", "Runs", "activity"),
	go("A", "automations", "Automations", "workflow"),
	// ⌘, as on every Mac app, also from a text field; G S beside the other places.
	{ ...go("S", "settings", "Settings", "settings", "preferences"), keys: ["Mod+,", "G S"], whileTyping: true, menu: "Yard" },

	// Automations (A57, A61): provided by the automations page; a button's "Run <label>…" is registered there too.
	{ id: "automations.runNow", title: "Run the selected automation now", group: "Automations", menu: "Run", icon: "play" },
	{ id: "automations.pause", title: "Pause or resume the selected automation", group: "Automations", menu: "Run", icon: "circle-pause", keywords: "enable disable" },
	{ id: "automations.move", title: "Move the selected automation to another runner", group: "Automations", menu: "Run", icon: "arrow-right-left", keywords: "runner" },
	// Prototypes (A45): provided by a prototype's page.
	{ id: "prototype.play", title: "Play or pause the prototype", group: "Prototypes", menu: "View", icon: "play", keywords: "player timeline" },
	{ id: "prototype.present", title: "Present the prototype", group: "Prototypes", menu: "View", icon: "presentation", keywords: "full screen review comment" },
	// Hosted apps (A72): provided by the apps page for the selected app.
	{ id: "apps.deploy", title: "Deploy demo", group: "Apps", menu: "Run", icon: "rocket", keywords: "host preview" },
	{ id: "apps.restart", title: "Restart the selected app", group: "Apps", menu: "Run", icon: "rotate-cw" },
	{ id: "apps.logs", title: "Show the selected app's logs", group: "Apps", menu: "View", icon: "terminal", keywords: "proxy requests" },
	{ id: "apps.move", title: "Move the selected app to another runner", group: "Apps", menu: "Run", icon: "arrow-right-left", keywords: "runner saves" },

	// A canvas's keys (`lib/canvas/canvas-keys.ts`, the toolbar's in `toolbar.svelte.ts`): `canvas` is on while a canvas
	// is on the page, and each handler passes the key on unless focus is in the canvas (or nowhere in particular).
	// Late, so a focused menu, editor or button keeps its own Escape, arrows, Enter and Space.
	...canvasCommands(),

	// Desktop only: the browser keeps its own tab keys. The rail's apps in order, less the hidden ones (`shell-commands.ts`).
	...Array.from({ length: 9 }, (_, i): CommandSpec => ({ id: `rail.${i + 1}`, title: `Rail app ${i + 1}`, group: "Go to", keys: [`Mod+Digit${i + 1}`], when: "desktop", menu: "Go" })),
	// The desktop app's own: its menu gives it ⇧⌘N (⌘N is New in this app).
	{ id: "window.new", title: "New window", group: "General", when: "desktop", menu: "Window", icon: "app-window" },
];
