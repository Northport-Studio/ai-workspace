/**
 * The live blocks a docs page can place with a ```` ```demo <id> ```` fence. The demos run on sample data;
 * `desktop-downloads` is live: Yard for desktop's downloads, read from this Yard's public releases.
 */
import type { Component } from "svelte";
import CanvasSelectDemo from "./CanvasSelectDemo.svelte";
import ContextChipsDemo from "./ContextChipsDemo.svelte";
import SpecFlowDemo from "./SpecFlowDemo.svelte";
import DesktopDownloadsLive from "#lib/runners/DesktopDownloadsLive.svelte";
import { DesktopDownloadsLiveState } from "#lib/runners/desktop-downloads-live.svelte.ts";

/** A demo: its component, and the props each placement of it is drawn with (a live one's own model). */
export interface Demo {
	title: string;
	component: Component<any>;
	props?: () => Record<string, unknown>;
}

export const DEMOS: Record<string, Demo> = {
	"canvas-select": { title: "Selecting and grouping blocks", component: CanvasSelectDemo },
	"spec-flow": { title: "From spec to pull request", component: SpecFlowDemo },
	"context-chips": { title: "Pointing the agent at blocks", component: ContextChipsDemo },
	"desktop-downloads": { title: "Download Yard for desktop", component: DesktopDownloadsLive, props: () => ({ live: new DesktopDownloadsLiveState() }) },
};

export const DEMO_IDS: string[] = Object.keys(DEMOS);
