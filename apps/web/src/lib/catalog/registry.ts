import type { Component } from "svelte";
import App from "./sections/App.svelte";
import Apps from "./sections/Apps.svelte";
import { covers as appsCovers } from "./sections/apps.covers.ts";
import { covers as appCovers } from "./sections/app.covers.ts";
import Canvas from "./sections/Canvas.svelte";
import { covers as canvasCovers } from "./sections/canvas.covers.ts";
import Conflicts from "./sections/Conflicts.svelte";
import { covers as conflictsCovers } from "./sections/conflicts.covers.ts";
import Container from "./sections/Container.svelte";
import { covers as containerCovers } from "./sections/container.covers.ts";
import Controls from "./sections/Controls.svelte";
import { covers as controlsCovers } from "./sections/controls.covers.ts";
import Files from "./sections/Files.svelte";
import { covers as filesCovers } from "./sections/files.covers.ts";
import Primitives from "./sections/Primitives.svelte";
import { covers as primitivesCovers } from "./sections/primitives.covers.ts";
import Settings from "./sections/Settings.svelte";
import { covers as settingsCovers } from "./sections/settings.covers.ts";
import Tokens from "./sections/Tokens.svelte";

export interface CatalogSection {
	id: string;
	title: string;
	blurb: string;
	component: Component;
	/** Names of the shared components this section demonstrates. */
	covers: string[];
}

export const CATALOG: CatalogSection[] = [
	{ id: "tokens", title: "Tokens", blurb: "Colour, type and elevation. Components use these and nothing else.", component: Tokens, covers: [] },
	{ id: "primitives", title: "Primitives", blurb: "Buttons, fields, badges and the dialog shell.", component: Primitives, covers: primitivesCovers },
	{ id: "controls", title: "Controls & overlays", blurb: "Menus, selects, tabs, toasts, option rows and resizable panes.", component: Controls, covers: controlsCovers },
	{ id: "app", title: "App chrome", blurb: "Header, sidebars, chat, footer, org pages.", component: App, covers: appCovers },
	{ id: "canvas", title: "Canvas", blurb: "Blocks, frames, connectors and canvas tools.", component: Canvas, covers: canvasCovers },
	{ id: "container", title: "Project", blurb: "Spec pane, agent plan, files, git and code.", component: Container, covers: containerCovers },
	{ id: "files", title: "Files", blurb: "The file tree of the sidebar and the Files views, with what a row can do.", component: Files, covers: filesCovers },
	{ id: "conflicts", title: "Conflicts", blurb: "Two changes to one file that could not be merged: the list, a clash shown against where both started, and pictures side by side.", component: Conflicts, covers: conflictsCovers },
	{ id: "settings", title: "Settings", blurb: "The workspace settings dialog: its tab rail, live usage (tiles, meters, sparklines, the storage bar), limits, the process table and project rows.", component: Settings, covers: settingsCovers },
	{ id: "apps", title: "Apps", blurb: "A project's apps on a runner with hosting: a row per app, its logs, the data browser and env values.", component: Apps, covers: appsCovers },
];
