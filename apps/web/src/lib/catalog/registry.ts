import type { Component } from "svelte";
import Tokens from "./sections/Tokens.svelte";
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
import { covers as reviewCovers } from "./sections/review.covers.ts";
import { covers as settingsCovers } from "./sections/settings.covers.ts";
import { covers as specsCovers } from "./sections/specs.covers.ts";
import { covers as statsCovers } from "./sections/stats.covers.ts";
import { covers as statusCovers } from "./sections/status.covers.ts";
import { covers as viewsCovers } from "./sections/views.covers.ts";

export interface CatalogSection {
	id: string;
	title: string;
	blurb: string;
	/** A page of its own for a section that is not made of component stories (the tokens); the others show their stories. */
	component?: Component<any>;
	/** Names of the shared components this section demonstrates. */
	covers: string[];
}

export const CATALOG: CatalogSection[] = [
	{ id: "tokens", title: "Tokens", blurb: "Colour, type, radius, shadow and motion. Components use these and nothing else.", component: Tokens, covers: [] },
	{ id: "primitives", title: "Primitives", blurb: "Buttons, fields, badges and the dialog shell.", covers: primitivesCovers },
	{ id: "controls", title: "Controls & overlays", blurb: "Menus, selects, tabs, toasts, option rows and resizable panes.", covers: controlsCovers },
	{ id: "app", title: "App chrome", blurb: "Header, sidebars, chat, footer, org pages.", covers: appCovers },
	{ id: "canvas", title: "Canvas", blurb: "Blocks, frames, connectors and canvas tools.", covers: canvasCovers },
	{ id: "container", title: "Project", blurb: "Spec pane, agent plan, files, git and code.", covers: containerCovers },
	{ id: "files", title: "Files", blurb: "The file tree of the sidebar and the Files views, with what a row can do.", covers: filesCovers },
	{ id: "conflicts", title: "Conflicts", blurb: "Two changes to one file that could not be merged: the list, a clash shown against where both started, and pictures side by side.", covers: conflictsCovers },
	{ id: "settings", title: "Settings", blurb: "The workspace settings dialog: its tab rail, live usage (tiles, meters, sparklines, the storage bar), limits, the process table and project rows.", covers: settingsCovers },
	{ id: "apps", title: "Apps", blurb: "A project's apps on a computer with hosting: a row per app, its logs, the data browser and env values.", covers: appsCovers },
	{ id: "monitors", title: "Monitors", blurb: "Flows, cron monitors and environments: the flow editor's parts, a run's steps, ping snippets, charts and the monitor blocks of the board.", covers: monitorsCovers },
	{ id: "status", title: "Status pages", blurb: "The public status page: the overall banner, a component with its 90 days of checks, incidents and maintenance.", covers: statusCovers },
	{ id: "boards", title: "Boards: docs and files", blurb: "A board as docs: its side nav of docs and files by kind, the composer that floats over a doc, blocks placed in a doc, Uploads with Move to…, the filing rules and the spec written from what is picked.", covers: boardsCovers },
	{ id: "navigation", title: "Navigation and lists", blurb: "The workspace's one sidebar, a phone's places, and blocks as a list: a tab's list view and the sidebar's outline.", covers: navigationCovers },
	{ id: "specs", title: "Specs and adding", blurb: "A spec as a block on a board, opened in its panel, the thin lines to the blocks it is about, and the one Add menu.", covers: specsCovers },
	{ id: "stats", title: "Stats and Quick start", blurb: "A stat as a block on a board in each of its states, the form that adds one, and Getting started: the guide Home shows, and its rows.", covers: statsCovers },
	{ id: "review", title: "Review digest", blurb: "A project's pull request read for review: the brief (what changed, before you deploy, read these first, everything else) and the ledger of changes by structure, with folds that show their proofs.", covers: reviewCovers },
	{ id: "prototypes", title: "Prototypes", blurb: "A prototype as a block on a board: its gallery of screens in each state, the review it opens into, and the form that starts one.", covers: prototypesCovers },
	{ id: "resources", title: "Resources", blurb: "What every page is built from: a reference as a chip or row (draggable by what its kind says), tabs, the picker, the card, agents and usage, the drop zone and the one set of view states.", covers: resourcesCovers },
	{ id: "actions", title: "Actions", blurb: "A workspace's repeatable work: the rows of the Actions page, a workflow's steps, a run's timeline, an action's form fields, versions with their diffs, secrets, the toolbox and the cards an action leaves in a chat.", covers: actionsCovers },
	{ id: "views", title: "Views", blurb: "What a mod or a feature declares instead of coding: layout, text, tables, boards, charts, status, forms and buttons that call actions, drawn from its data.", covers: viewsCovers },
];
