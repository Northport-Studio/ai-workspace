/**
 * The live blocks a docs page can place with a ```` ```demo <id> ```` fence. The demos run on sample data;
 * `desktop-downloads` is live: Yard for desktop's downloads, read from this Yard's public releases.
 */
import type { Component } from "svelte";
import CanvasSelectDemo from "./CanvasSelectDemo.svelte";
import ContextChipsDemo from "./ContextChipsDemo.svelte";
import SpecFlowDemo from "./SpecFlowDemo.svelte";
import DesktopDownloadsLive from "#lib/runners/DesktopDownloadsLive.svelte";

export const DEMOS: Record<string, { title: string; component: Component }> = {
	"canvas-select": { title: "Selecting and grouping blocks", component: CanvasSelectDemo },
	"spec-flow": { title: "From spec to pull request", component: SpecFlowDemo },
	"context-chips": { title: "Pointing the agent at blocks", component: ContextChipsDemo },
	"desktop-downloads": { title: "Download Yard for desktop", component: DesktopDownloadsLive },
};

export const DEMO_IDS: string[] = Object.keys(DEMOS);
