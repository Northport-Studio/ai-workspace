import type { Component } from "svelte";
import Dark from "./sections/Dark.svelte";
import Foundations from "./sections/Foundations.svelte";
import Hierarchy from "./sections/Hierarchy.svelte";
import LogoMarks from "./sections/LogoMarks.svelte";
import { covers as actionsCovers } from "./sections/actions.covers.ts";
import { covers as appCovers } from "./sections/app.covers.ts";
import { covers as appsCovers } from "./sections/apps.covers.ts";
import { covers as boardsCovers } from "./sections/boards.covers.ts";
import { covers as canvasCovers } from "./sections/canvas.covers.ts";
import { covers as conflictsCovers } from "./sections/conflicts.covers.ts";
import { covers as containerCovers } from "./sections/container.covers.ts";
import { covers as controlsCovers } from "./sections/controls.covers.ts";
import { covers as filesCovers } from "./sections/files.covers.ts";
import { covers as monitorsCovers } from "./sections/monitors.covers.ts";
import { covers as navigationCovers } from "./sections/navigation.covers.ts";
import { covers as primitivesCovers } from "./sections/primitives.covers.ts";
import { covers as prototypesCovers } from "./sections/prototypes.covers.ts";
import { covers as resourcesCovers } from "./sections/resources.covers.ts";
import { covers as settingsCovers } from "./sections/settings.covers.ts";
import { covers as specsCovers } from "./sections/specs.covers.ts";
import { covers as statsCovers } from "./sections/stats.covers.ts";
import { covers as statusCovers } from "./sections/status.covers.ts";
import { covers as viewsCovers } from "./sections/views.covers.ts";
import { covers as paneActionsCovers } from "./sections/pane-actions.covers.ts";
import { covers as paneFeedbackCovers } from "./sections/pane-feedback.covers.ts";
import { covers as paneInputsCovers } from "./sections/pane-inputs.covers.ts";
import { covers as paneMenusCovers } from "./sections/pane-menus.covers.ts";
import { covers as paneCollectionsCovers } from "./sections/pane-collections.covers.ts";
import { covers as paneNavigationCovers } from "./sections/pane-navigation.covers.ts";
import { covers as paneObjectsCovers } from "./sections/pane-objects.covers.ts";
import { covers as paneLayoutCovers } from "./sections/pane-layout.covers.ts";
import { covers as paneDataCovers } from "./sections/pane-data.covers.ts";
import { covers as paneCodeCovers } from "./sections/pane-code.covers.ts";
import { covers as paneRichCovers } from "./sections/pane-rich.covers.ts";

export interface CatalogSection {
	id: string;
	title: string;
	blurb: string;
	/** A sheet of its own for a section that is not made of component stories (foundations, hierarchy, logo marks); the others show their stories. */
	component?: Component<any>;
	/** Names of the shared components this section demonstrates. */
	covers: string[];
}

/**
 * The sections before the round-3 rebuild (F15), each with the section its components moved to. Old `?section=` links
 * and a story's old `section` resolve through `SECTION_ALIASES`; `MOVED` sends single components elsewhere.
 */
const GROUPS: { id: string; covers: string[]; to: string }[] = [
	{ id: "tokens", covers: [], to: "foundations" },
	{ id: "primitives", covers: primitivesCovers, to: "actions" },
	{ id: "controls", covers: controlsCovers, to: "menus" },
	{ id: "app", covers: appCovers, to: "layout" },
	{ id: "canvas", covers: canvasCovers, to: "rich" },
	{ id: "container", covers: containerCovers, to: "code" },
	{ id: "files", covers: filesCovers, to: "collections" },
	{ id: "conflicts", covers: conflictsCovers, to: "code" },
	{ id: "settings", covers: settingsCovers, to: "data" },
	{ id: "apps", covers: appsCovers, to: "data" },
	{ id: "monitors", covers: monitorsCovers, to: "data" },
	{ id: "status", covers: statusCovers, to: "feedback" },
	{ id: "boards", covers: boardsCovers, to: "patterns" },
	{ id: "navigation", covers: navigationCovers, to: "navigation" },
	{ id: "specs", covers: specsCovers, to: "patterns" },
	{ id: "stats", covers: statsCovers, to: "data" },
	{ id: "prototypes", covers: prototypesCovers, to: "patterns" },
	{ id: "resources", covers: resourcesCovers, to: "objects" },
	// The workflow Actions page: `actions` is now the buttons' section, so this group keeps no alias.
	{ id: "actions", covers: actionsCovers, to: "patterns" },
	{ id: "views", covers: viewsCovers, to: "patterns" },
	// The Pane components Yard had no version of (F16–F21), one group per section they were added to.
	{ id: "pane-actions", covers: paneActionsCovers, to: "actions" },
	{ id: "pane-feedback", covers: paneFeedbackCovers, to: "feedback" },
	{ id: "pane-inputs", covers: paneInputsCovers, to: "inputs" },
	{ id: "pane-menus", covers: paneMenusCovers, to: "menus" },
	{ id: "pane-collections", covers: paneCollectionsCovers, to: "collections" },
	{ id: "pane-navigation", covers: paneNavigationCovers, to: "navigation" },
	{ id: "pane-objects", covers: paneObjectsCovers, to: "objects" },
	{ id: "pane-layout", covers: paneLayoutCovers, to: "layout" },
	{ id: "pane-data", covers: paneDataCovers, to: "data" },
	{ id: "pane-code", covers: paneCodeCovers, to: "code" },
	{ id: "pane-rich", covers: paneRichCovers, to: "rich" },
];

/** Components whose round-3 section differs from the one their old group moved to. */
const MOVED: Record<string, string> = {
	Avatar: "objects",
	AvatarStack: "objects",
	Logo: "logo-marks",
	AgentLogo: "logo-marks",
	Icon: "foundations",
	Checkbox: "inputs",
	TextArea: "inputs",
	TextField: "inputs",
	Toggle: "inputs",
	CodeInput: "inputs",
	Field: "inputs",
	RadioCard: "inputs",
	Segmented: "inputs",
	Select: "inputs",
	SettingRow: "inputs",
	TokenField: "inputs",
	Dot: "feedback",
	Status: "feedback",
	Tag: "feedback",
	Spinner: "feedback",
	Banner: "feedback",
	EmptyState: "feedback",
	Skeleton: "feedback",
	Toaster: "feedback",
	OfflineBanner: "feedback",
	ViewState: "feedback",
	Kbd: "actions",
	Modal: "menus",
	Divider: "layout",
	ResizeHandle: "layout",
	WindowHeader: "layout",
	RemovedRow: "collections",
	ListRow: "collections",
	ListSection: "collections",
	ListTable: "collections",
	ListTableGroup: "collections",
	Tabs: "navigation",
	Sidebar: "navigation",
	TopNav: "navigation",
	NavMenu: "navigation",
	DiffLines: "code",
	TerminalFrame: "code",
	CommandPalette: "menus",
	ActionSheet: "menus",
	Sheet: "menus",
	Drawer: "menus",
	Card: "layout",
};

/** Old section id → its round-3 section. An id that is still a section of its own is not aliased. */
export const SECTION_ALIASES: Record<string, string> = {
	tokens: "foundations",
	primitives: "actions",
	controls: "menus",
	app: "layout",
	canvas: "rich",
	container: "code",
	files: "collections",
	conflicts: "code",
	settings: "data",
	apps: "data",
	monitors: "data",
	status: "feedback",
	boards: "patterns",
	specs: "patterns",
	stats: "data",
	prototypes: "patterns",
	resources: "objects",
	views: "patterns",
};

/** A section id as the catalog shows it now: an old id resolves to its round-3 section. */
export function resolveSection(id: string): string {
	return SECTION_ALIASES[id] ?? id;
}

function coversOf(id: string): string[] {
	return GROUPS.flatMap((g) => g.covers.filter((name) => (MOVED[name] ?? g.to) === id));
}

/** A section with the components its groups send to it. */
const section = (s: Omit<CatalogSection, "covers">): CatalogSection => ({ ...s, covers: coversOf(s.id) });

/** The round-3 sheets, in their order, then the groups round 3 has no sheet for. */
export const CATALOG: CatalogSection[] = [
	section({ id: "foundations", title: "Foundations", blurb: "Colour, type at both scales, space, radii, shadows and focus, icons and motion: Pane's tokens, which components use and nothing else.", component: Foundations }),
	section({ id: "actions", title: "Actions", blurb: "Buttons, icon buttons, shortcuts and the controls that start something." }),
	section({ id: "menus", title: "Menus and overlays", blurb: "Menus, popovers, dialogs, sheets, the palette and toasts: what floats over the page." }),
	section({ id: "inputs", title: "Inputs", blurb: "Text fields, checkboxes, switches, selects, segmented controls and option cards." }),
	section({ id: "collections", title: "Collections", blurb: "Lists, rows, tables and the file tree, with what a row can do." }),
	section({ id: "navigation", title: "Navigation", blurb: "The sidebar, tabs, a phone's places and blocks as a list." }),
	section({ id: "feedback", title: "Feedback", blurb: "Status dots, badges, banners, empty and loading states, and the public status page." }),
	section({ id: "objects", title: "Objects and agents", blurb: "A reference as a chip or row, avatars, cards, the picker, agents and usage." }),
	section({ id: "layout", title: "Layout", blurb: "The app's frame: header, side and bottom panels, chat, footer and pane grids." }),
	section({ id: "dark", title: "Dark", blurb: "The sheets in the dark theme, side by side with light.", component: Dark }),
	section({ id: "hierarchy", title: "Hierarchy", blurb: "How weight, size, colour and space rank what is on a page.", component: Hierarchy }),
	section({ id: "logo-marks", title: "Logo and marks", blurb: "The Yard mark and wordmark, and each agent's mark from the agent catalog.", component: LogoMarks }),
	section({ id: "data", title: "Data", blurb: "Usage tiles, meters, charts, monitors, apps and settings tables." }),
	section({ id: "code", title: "Code", blurb: "Diffs, git, the terminal frame, conflicts and the project's code panes." }),
	section({ id: "rich", title: "Rich content", blurb: "Blocks, frames, comments, files and canvas tools." }),
	section({ id: "patterns", title: "Patterns", blurb: "Whole pieces made of the parts: boards as docs, specs, prototypes, actions and declared views." }),
];
