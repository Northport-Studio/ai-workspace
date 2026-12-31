import { defineStory, type ArgType, type Story } from "../story.ts";
import ResearchExamplesStory from "./ResearchExamplesStory.svelte";

// W17: the Research library's example viewer (step 61).
const section = "rich";
const argTypes = {
	open: { control: "select", options: ["exm_lights", "exm_hud", "exm_bands", "exm_paint"], label: "Example" },
	phone: { control: "boolean", label: "Phone" },
} satisfies Record<string, ArgType>;

const stories: Story[] = [
	defineStory({
		component: "ExampleViewer",
		title: "ExampleViewer (Research)",
		section,
		note: "a research doc's examples: the list, a three.js stage (Orbit/Pan/Zoom, Lit/Wire, an A/B split of two variants with their measured numbers, fps/draw calls/triangles, an axes gizmo, a clip timeline), the inspector with params, numbers, sources and files; a clear empty state without WebGL",
		render: ResearchExamplesStory,
		argTypes,
		args: { open: "exm_lights", phone: false },
		presets: { "A/B scene": {}, "Shader error": { open: "exm_bands" }, Material: { open: "exm_paint" }, Phone: { phone: true } },
	}),
	defineStory({
		component: "WebSandbox",
		title: "WebSandbox (Research)",
		section,
		note: "a web example's variants side by side in locked frames (scripts only, no network), at phone, tablet or desktop width; the params are posted to each page, the chosen variant's source is in the inspector",
		render: ResearchExamplesStory,
		argTypes,
		args: { open: "exm_hud", phone: false },
		presets: { "Side by side": {}, Phone: { phone: true } },
	}),
];

export default stories;
