/** What `Sidebar.svelte` takes: its props and the rows, sections, places and links it draws. */
import type { Snippet } from "svelte";
import type { IconName } from "../../icons.ts";
import type { StatusTone } from "../../Status.svelte";
import type { NavItemKind } from "../NavItemMenu.svelte";
import type { MenuPoint } from "../../controls/context-menu.ts";
import type { WorkRef } from "../composer/work.ts";
import type { ProjectState } from "../ProjectStateCard.svelte";

/** What a row's hover card shows: facts by kind, or a project's state. */
export interface NavCard {
	/** "Prototype", "Doc"…: the kind in words. */
	kind: string;
	title: string;
	/** A project's state, drawn as its own card. */
	project?: ProjectState;
	/** A picture: a prototype's newest screen, a canvas preview. */
	image?: string;
	/** The top of a doc, a question, a description. */
	text?: string;
	/** Label and value pairs: "Round 3", "Edited 2 hours ago". */
	facts?: { label: string; value: string }[];
	/** Quick links. */
	links?: { label: string; href: string }[];
}

/** A row of the list: a project, a pin, a monitor, Apps… */
export interface NavDoc {
	id: string;
	title: string;
	href: string;
	icon: IconName;
	/** What it is; a doc when left out. */
	kind?: NavItemKind;
	/** On screen: the lichen row. */
	current?: boolean;
	/** Still "Untitled" (or naming itself): in italics. */
	untitled?: boolean;
	/** A second line under the title. */
	detail?: string;
	/** The title's tooltip when the title alone does not say which it is (two projects of one name): "Foundation, atlas, started 2h ago". */
	tip?: string;
	/** A small status dot at the right: waiting for an answer (warn), a healthy monitor (ok). */
	dot?: StatusTone;
	/**
	 * Something new in it for you (a thing you follow, a conversation): its title bold with a dot at the right. False:
	 * followed and read, its title muted. Left out: not followed, drawn as usual.
	 */
	unread?: boolean;
	/** Mentions of you in it since you last opened it: an `@` count at the right. */
	mentions?: number;
	/** How many chats it has, at the right. */
	chats?: number;
	/** Still being worked on: a spinner at the right, and its title greyed in italics. */
	running?: boolean;
	/** Shown in a card beside the row while it is hovered. */
	card?: NavCard;
	/** A few words at the right, with a tone: a project's "asks", a monitor's "1 failing". */
	note?: { label: string; tone?: StatusTone };
	/** A number at the right: Apps running. */
	count?: number;
	/** Picked whole for the composer (a check beside its name). */
	ticked?: boolean;
	/** In the selection of several rows (⌘/Ctrl- or Shift-click, a long press, see `onitemselect`). */
	selected?: boolean;
	/** Put away: listed under "Archived". */
	archived?: boolean;
	/** Its ⋯ menu is offered. */
	menu?: boolean;
	/** The document it is kept in: null for the workspace's own. */
	sheetId?: string | null;
	/** Pinned: a pin icon at the right. */
	pinned?: boolean;
	/** A small icon at the right, before the note, saying how it relates to something: a prototype in a project. */
	mark?: { icon: IconName; label: string };
	/** Outlined: it belongs with what is on screen (the project of the prototype shown). */
	related?: boolean;
	/** What it stands for when kind and id do not say (a pinned file or block); a drag carries it. */
	ref?: WorkRef;
	/** A row that acts rather than goes somewhere. */
	onselect?: () => void;
	/** Drawn in place of the icon, with its word as the name: a project's Working, Ready, Needs you. */
	/** `title`: why, when it needs saying ("Setup failed" and its reason): its tooltip and accessible name. */
	status?: { label: string; tone: StatusTone; spin?: boolean; title?: string };
	/** Indents it under the row it belongs to. */
	depth?: number;
	/** Shows a chevron at the right: pointing down while it is unfolded. */
	unfolds?: "folded" | "open";
	/**
	 * The chevron is a button of its own at the left (a parent project's sub-projects): it folds or unfolds the row's
	 * children without opening the row, and says so with `aria-expanded`.
	 */
	onfold?: () => void;
	/** What `onfold` folds, for its accessible name ("sub-projects"). */
	foldsWhat?: string;
	/** What it holds, drawn under it. */
	children?: NavDoc[];
	/** Its title is a path, a branch or a hash: the mono font. */
	mono?: boolean;
	/** The branch a repository is read at, at the right in the secondary colour. */
	branch?: string;
}

/** A section of the list under a quiet heading: Active, Pinned (which folds), Runs. */
export interface NavKindSection {
	/** No heading: its rows only. */
	headless?: boolean;
	/** A section a mod adds is `view:<mod>/<view>`. */
	id: "workspace" | "active" | "runs" | "quiet" | "uploads" | "earlier" | "docs" | "prototypes" | "projects" | "research" | "canvases" | "pinned" | "repos" | "goals" | "needs_you" | "recent" | "working" | "ready" | "drafts" | "monitors" | "apps" | "insights" | "outline" | "unread" | "files" | "sources" | "states" | "chats" | "library" | "messages" | `view:${string}`;
	label: string;
	/** Its heading opens this (Projects opens the projects list); folding is then the chevron beside it. */
	href?: string;
	/** Drawn instead of its rows: a mod's view (`sidebar.section`), given the section's id. */
	body?: Snippet<[string]>;
	/** Its rows. */
	items: NavDoc[];
	/** How many it holds, at the right of a folding heading. */
	total?: number;
	/** Something in it is at work (info) or waits (warn): for lists that group by state (Home's). */
	dot?: StatusTone;
	/** Folds to its heading (the heading is then a button with the count and a chevron); left out, it never folds. */
	folded?: boolean;
	/**
	 * A row under its rows: a link to everything of its kind ("All pinned"), or a toggle that shows more of its rows in
	 * place ("Show 3 more" / "Show less", `expanded` once they show).
	 */
	more?: { label: string; href: string } | { label: string; onselect: () => void; expanded: boolean };
	/** Links under its rows, before `more`: "Merge queue 3". */
	links?: NavSectionLink[];
	/** Said when it holds nothing; nothing is said when left out. */
	empty?: string;
	/** Pinned: refs dropped on it are pinned (`onpindrop`). */
	pins?: boolean;
	/** A quiet heading drawn above it, over the folders that follow: "Resources". */
	group?: string;
	/** A folder of Resources: a folder icon on its heading, and no gap above it under its group. */
	folder?: boolean;
	/** A "+" at the right of its heading: what it makes ("New doc"). */
	add?: { label: string; onselect: () => void };
	/** A folder's ⋯ beside its "+": more ways to add, and where its kind is managed. `divider` draws a line above the item; `hint` is a quiet word at its right. */
	menu?: { id: string; label: string; icon: IconName; hint?: string; divider?: boolean; onselect: () => void }[];
}

/** A place at the top of the sidebar: Home, Projects, Goals, Files, Search. */
export interface NavPlace {
	/** Also `data-sidebar-nav`. */
	id: string;
	label: string;
	icon: IconName;
	/** Where it goes; a place without one acts (`onselect`). */
	href?: string;
	/** Acts instead of going: Search opens the palette, Goals a menu of goals. Gets the row, for a menu to hang from. */
	onselect?: (anchor: HTMLElement) => void;
	/** A quiet number at the right: "24". */
	count?: number | string;
	/** Its shortcut at the right ("⌘K"), hidden on a phone. */
	keys?: string;
	/** On screen: the lichen row. */
	current?: boolean;
	/** Something in it waits: a dot before the count, named for a screen reader. */
	dot?: { tone: StatusTone; label: string };
	/** Has a card to show while it is hovered or focused: called with the row on the way in, null on the way out. */
	onhover?: (anchor: HTMLElement | null) => void;
	/** It opens a menu, open now or not. */
	menu?: { open: boolean };
	/** Has a menu of its own on a right-click (where it shows, for a mod's row): the row, and the pointer (none from the keyboard). */
	oncontextmenu?: (anchor: HTMLElement, point?: MenuPoint) => void;
	/** `data-*` attributes on its row, for tests and capture targets. */
	data?: Record<string, string | undefined>;
}

/** A link under a section's rows. */
export interface NavSectionLink {
	id: string;
	label: string;
	href: string;
	icon?: IconName;
	/** How many it leads to, at the right: "Merge queue 3". */
	count?: number;
	/** Its label as a status in this tone ("Merge queue paused", warn). */
	tone?: StatusTone;
	/** Names it for a screen reader when the label and count alone do not say enough. */
	ariaLabel?: string;
}

/** What a row's ⋯ menu is drawn with (`itemMenu`): the row, the button it hangs from, and the row's own commands. */
export interface NavItemMenuArgs {
	item: NavDoc;
	anchor: HTMLElement;
	/** Where a right-click on the row was: the menu opens there instead of under ⋯. */
	point?: MenuPoint;
	onclose: () => void;
	/** Types a new name in the row; absent without `onitemrename`. */
	rename?: () => void;
	/** Selects the row or takes it out of the selection, as a long press does; absent when it cannot be selected. */
	select?: () => void;
	/** The section the row is listed in (a row can be listed in more than one): its selection is that section's. */
	section?: NavKindSection["id"] | null;
}

/**
 * How a row joins the selection: "toggle" (⌘/Ctrl-click, which takes the open row along), "range" (Shift-click), or
 * "pick" (a long press, "Select" in its menu, or a tap while picking): that row alone.
 */
export type NavSelectHow = "toggle" | "range" | "pick";

export interface SidebarProps {
	/** `beside` the page; a `drawer` over it (roomier rows). */
	variant?: "beside" | "drawer";
	/** The workspace switcher: the logo, the name and its chevron. */
	switcher: Snippet;
	/** New (⌘J). Left out for viewers. */
	onnew?: () => void;
	/** Above New: the context box (`ContextTray`). */
	context?: Snippet;
	newKeys?: string;
	/** Home, Projects, Goals, Files, Search. */
	places: NavPlace[];
	/** Active, Pinned, Runs. */
	sections: NavKindSection[];
	/** At the foot: Workspace settings, the account and its bell. */
	foot: Snippet;
	/** Over the foot: the bar of what is selected in the list. */
	selection?: Snippet;
	/** Under the sections: what mods put in the sidebar (the `sidebar.section` view slot). */
	after?: Snippet;
	/** A folding section's heading was pressed: fold it or unfold it. */
	onkindfold?: (kind: NavKindSection["id"]) => void;
	/** A row's ⋯ menu, drawn by the host (`NavItemMenu`) while it is open. */
	itemMenu?: Snippet<[NavItemMenuArgs]>;
	/** The name typed in a row after "Rename" in its menu; absent for someone who may not rename. */
	onitemrename?: (item: NavDoc, title: string) => void;
	/** A row whose name is typed in at once, as "Rename" does. Each new id starts it once. */
	renaming?: string | null;
	/** A row is dragged, from the section it is listed in: the host puts what it stands for on the drag (with the rest of a selection it is in). Rows are not draggable without it. */
	onitemdrag?: (item: NavDoc, event: DragEvent, section: NavKindSection["id"] | null) => void;
	/** Which rows the host lets go: they show the handle. */
	rowdraggable?: (item: NavDoc) => boolean;
	/** A ref was dropped in the Pinned section: pin it at the index among its rows (the end when left out). Absent: not a drop target. */
	onpindrop?: (ref: WorkRef, at?: number) => void;
	/** A ref was dropped on a row: attach it to the row. Absent: rows are not drop targets. */
	onattachdrop?: (target: NavDoc, ref: WorkRef) => void;
	/** An item was held over a row long enough: open what the row stands for, so the item can be dropped on its page. */
	onholdopen?: (target: NavDoc) => void;
	/** Whether things can be attached to this row (a project); with `dragged`, a row of this sidebar, whether that one can. */
	attachable?: (target: NavDoc, dragged?: NavDoc | null) => boolean;
	/** Whether a row dragged within `section` can be put before or after `target` there (Active's projects). */
	rowmovable?: (section: NavKindSection["id"], dragged: NavDoc, target: NavDoc) => boolean;
	/** A row was dropped before (or `after`) another of its section, where `rowmovable` lets it. */
	onrowmove?: (section: NavKindSection["id"], dragged: NavDoc, target: NavDoc, after: boolean) => void;
	/** A row was clicked with ⌘/Ctrl or Shift, or held on a touch screen: the host selects it in the section it is listed in. The click then goes nowhere. */
	onitemselect?: (item: NavDoc, how: NavSelectHow, section: NavKindSection["id"] | null) => void;
	/** Ctrl/Cmd+C with a row focused (and no text selected): the host puts what it stands for on the clipboard (`event.clipboardData`) and cancels the event. */
	onitemcopy?: (item: NavDoc, event: ClipboardEvent, section: NavKindSection["id"] | null) => void;
	/** A row with a menu held on a touch screen (outside a selection by touch): the host opens its action sheet. Without it, holding selects. */
	onitemhold?: (item: NavDoc, section: NavKindSection["id"] | null) => void;
	/** The row held now (its sheet is open): drawn lifted. */
	held?: string | null;
	/** The section whose rows are being picked by touch: a plain tap on one of its rows selects it or takes it out instead of opening it. */
	selecting?: NavKindSection["id"] | null;
	/** The kinds of rows, or the sections, whose rows can be selected several at once. */
	selectable?: (NavItemKind | NavKindSection["id"])[];
	/** A row was clicked without a modifier key: the host goes there (and closes a drawer). */
	onnavigate: (href: string) => void;
	/** Closes the drawer: its button sits at the edge of the switcher's row. */
	onclose?: () => void;
	/** How wide it is drawn beside the page (px); 264 when left out. */
	width?: number;
	/** Its right edge is dragged to resize it, between `min` and `max`: the width asked for, the end of a drag, and a double click or Home (back to the default). */
	resize?: { min: number; max: number; onresize: (width: number) => void; onend: () => void; onreset: () => void };
}
