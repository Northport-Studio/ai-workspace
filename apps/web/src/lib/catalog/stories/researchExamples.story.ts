import { defineStory, type ArgType, type Story } from "../story.ts";
import ResearchExamplesStory from "./ResearchExamplesStory.svelte";

// W17: the Research library's example viewer (step 61).
const section = "rich";
const argTypes = {
	open: {
		control: "select",
		options: ["exm_lights", "exm_hud", "exm_bands", "exm_paint", "exm_csv", "exm_json", "exm_notebook", "exm_image", "exm_model", "exm_spring", "exm_scan"],
		label: "Example",
	},
	phone: { control: "boolean", label: "Phone" },
} satisfies Record<string, ArgType>;

const stories: Story[] = [
	defineStory({
		component: "ExampleViewer",
		title: "ExampleViewer (Research)",
		section,
		note: "a research doc's examples: the list, a three.js stage (Orbit/Pan/Zoom, Lit/Wire, an A/B split of two variants with their measured numbers, fps/draw calls/triangles, an axes gizmo, a clip timeline), the inspector with params, numbers, sources and files; a clear empty state without WebGL. Every other file opens too: CSV as a table with a Chart switch, JSON as a tree, a notebook's saved cells, an SVG picture, an STL model, a playground whose measurements show live under Live, and a file list for a format with no viewer",
		render: ResearchExamplesStory,
		argTypes,
		args: { open: "exm_lights", phone: false },
		presets: {
			"A/B scene": {},
			"Shader error": { open: "exm_bands" },
			Material: { open: "exm_paint" },
			"CSV chart": { open: "exm_csv" },
			"JSON tree": { open: "exm_json" },
			Notebook: { open: "exm_notebook" },
			Picture: { open: "exm_image" },
			"STL model": { open: "exm_model" },
			Playground: { open: "exm_spring" },
			"Files fallback": { open: "exm_scan" },
			Phone: { phone: true },
		},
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
