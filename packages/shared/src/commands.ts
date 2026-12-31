/**
 * The app menu bar's groups (O plan §2.12, F[menubar]): Yard, File, Edit, View, Item, Agent, Window, Help. The desktop
 * app builds its native Tauri menu from this list (apps/desktop/src/lib/menu.ts sends it to the shell); the ids are the
 * web command registry's (apps/web/src/lib/commands/defaults.ts) wherever the web has the command, so a menu item and
 * the web palette run the same thing. Ids under `yard.`, `help.`, `run.` and `window.web` are the desktop app's own.
 *
 * Data only: no Svelte and no Tauri here.
 */

export type MenuGroupName = "Yard" | "File" | "Edit" | "View" | "Item" | "Agent" | "Window" | "Help";

/** An item the OS draws and carries out itself (text editing needs these on macOS). */
export type NativeMenuItem = "undo" | "redo" | "cut" | "copy" | "paste" | "selectAll" | "minimize" | "zoom" | "fullscreen" | "hide" | "hideOthers" | "about";

export type MenuEntry =
	| { type: "item"; id: string; title: string; /** Tauri accelerator (`CmdOrCtrl+K`). */ accel?: string }
	| { type: "native"; item: NativeMenuItem }
	| { type: "separator" };

export interface MenuGroup {
	name: MenuGroupName;
	entries: MenuEntry[];
}

const item = (id: string, title: string, accel?: string): MenuEntry => ({ type: "item", id, title, ...(accel ? { accel } : {}) });
const native = (name: NativeMenuItem): MenuEntry => ({ type: "native", item: name });
const sep: MenuEntry = { type: "separator" };

export const MENU_GROUPS: MenuGroupName[] = ["Yard", "File", "Edit", "View", "Item", "Agent", "Window", "Help"];

export const DESKTOP_MENU: MenuGroup[] = [
	{
		name: "Yard",
		entries: [native("about"), sep, item("yard.settings", "Settings…", "CmdOrCtrl+,"), item("yard.updates", "Check for updates…"), sep, native("hide"), native("hideOthers"), sep, item("yard.quit", "Quit Yard", "CmdOrCtrl+Q")],
	},
	{
		name: "File",
		entries: [item("compose", "New in this app", "CmdOrCtrl+N"), item("window.new", "New window", "CmdOrCtrl+Shift+N"), sep, item("palette.files", "Go to file…", "CmdOrCtrl+O"), item("palette.projects", "Switch project…", "CmdOrCtrl+P"), sep, item("file.print", "Print…")],
	},
	{
		name: "Edit",
		entries: [native("undo"), native("redo"), sep, native("cut"), native("copy"), native("paste"), native("selectAll"), sep, item("rename", "Rename"), item("palette.search", "Search…", "CmdOrCtrl+K")],
	},
	{
		name: "View",
		entries: [
			item("palette.commands", "Command palette…", "CmdOrCtrl+Shift+P"),
			sep,
			item("sidebar.toggle", "Toggle sidebar", "CmdOrCtrl+\\"),
			item("panel.toggle", "Toggle right panel", "CmdOrCtrl+Alt+B"),
			item("bottom.toggle", "Toggle bottom panel"),
			sep,
			item("pane.zoomIn", "Zoom in", "CmdOrCtrl+="),
			item("pane.zoomOut", "Zoom out", "CmdOrCtrl+-"),
			item("pane.zoomReset", "Actual size", "CmdOrCtrl+Alt+0"),
			sep,
			native("fullscreen"),
		],
	},
	{
		name: "Item",
		entries: [item("go.items", "Items"), item("palette.items", "Go to item…"), sep, item("go.inbox", "Inbox"), item("go.docs", "Docs"), item("go.files", "Files"), item("go.runs", "Runs"), item("go.automations", "Automations")],
	},
	{
		name: "Agent",
		entries: [item("ask", "Ask…", "CmdOrCtrl+J"), item("chat.object", "Chat on this object", "CmdOrCtrl+."), sep, item("run.last", "Run last project locally", "CmdOrCtrl+R"), item("run.page", "Local runs")],
	},
	{
		name: "Window",
		entries: [native("minimize"), native("zoom"), sep, item("yard.window", "Yard for desktop"), item("window.web", "Open Yard in a window"), sep, item("pane.splitRight", "Split right"), item("pane.reopen", "Reopen closed tab")],
	},
	{
		name: "Help",
		entries: [item("help.feedback", "Send feedback…"), item("shortcuts", "Keyboard shortcuts"), item("help.docs", "Docs"), item("help.whatsNew", "What's new")],
	},
];

/** Every item id the menu carries, in menu order. */
export function menuItemIds(menu: MenuGroup[] = DESKTOP_MENU): string[] {
	return menu.flatMap((g) => g.entries.flatMap((e) => (e.type === "item" ? [e.id] : [])));
}
