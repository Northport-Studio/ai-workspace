import { defineStory, type Args, type Story } from "../story.ts";
import ViewsStory from "./ViewsStory.svelte";

type Part = Omit<Story, "section" | "title" | "render" | "argTypes" | "args"> & { component: string; states: string[] };
const presets = (states: string[]): Record<string, Args> => Object.fromEntries(states.map((s) => [s[0]!.toUpperCase() + s.slice(1), { state: s }]));
const view = ({ states, ...part }: Part): Story =>
	defineStory({
		...part,
		title: part.component,
		section: "views",
		render: ViewsStory,
		argTypes: { state: { control: "select", options: states, label: "State" } },
		args: { kind: part.component, state: states[0]! },
		presets: presets(states),
	});

export default [
	view({ component: "ViewRenderer", note: "a mod's declared view with its data: ready, loading, failed to load (in words), no rows (the table's own empty line) and words that run long; on a phone the table turns into cards", states: ["ready", "loading", "error", "empty", "long text"] }),
	view({ component: "ViewNode", note: "one node of a view: numbers, progress, charts, key values and an empty state; without rows a chart says No data yet", states: ["ready", "empty"] }),
	view({ component: "ViewStat", note: "a stat box: value, label, delta coloured by whether up is good, a sparkline and a caption; a missing value reads None; long labels cut to one line, long values wrap", states: ["ready", "empty", "long text"] }),
	view({ component: "ViewSvg", note: "SVG written in a view, sanitized and coloured by token names, data-each repeats an element per row; a drawing past the sanitizer's length says so; no rows draws only the frame", states: ["ready", "empty", "error"] }),
	view({ component: "ViewCanvas", note: "declared shapes replayed on a canvas, no code; without rows only the background and label are drawn", states: ["ready", "empty"] }),
	view({ component: "ViewFrame", note: "a sandboxed frame (scripts only, no same origin, no network) sent its data by message; it sets its own height. Empty HTML gives an empty frame", states: ["ready", "empty"] }),
	defineStory({
		component: "ViewCard",
		title: "ViewCard",
		section: "views",
		note: "a view an AI reply drafted, drawn in the chat with Save to mod; a long title cuts to one line beside the button",
		render: ViewsStory,
		argTypes: { state: { control: "select", options: ["ready", "long text"], label: "State" }, save: { control: "boolean", label: "Save to mod" } },
		args: { kind: "ViewCard", state: "ready", save: true },
		presets: { Ready: { state: "ready" }, "Long text": { state: "long text" }, "Without Save": { save: false } },
	}),
];
