/** The live demos a docs page can place with a ```` ```demo <id> ```` fence. Each runs on sample data only. */
import type { Component } from "svelte";
import CanvasSelectDemo from "./CanvasSelectDemo.svelte";
import ContextChipsDemo from "./ContextChipsDemo.svelte";
import SpecFlowDemo from "./SpecFlowDemo.svelte";

export const DEMOS: Record<string, { title: string; component: Component }> = {
	"canvas-select": { title: "Selecting and grouping blocks", component: CanvasSelectDemo },
	"spec-flow": { title: "From spec to pull request", component: SpecFlowDemo },
	"context-chips": { title: "Pointing the agent at blocks", component: ContextChipsDemo },
};

export const DEMO_IDS: string[] = Object.keys(DEMOS);
