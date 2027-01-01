import { defineStory } from "../story.ts";
import DocChangesStory from "./DocChangesStory.svelte";

export default [
	defineStory({
		component: "DocAside",
		title: "DocAside",
		section: "data",
		note: "a doc's right column (A29) and phone sheet (A35): Comments on passages with an agent's proposal (Apply, See run), Agent changes by run (Accept, Reject, Undo, Accept all), and the ⋯ sheet",
		render: DocChangesStory,
		frame: { width: 420, height: 840 },
		argTypes: { view: { control: "select", options: ["comments", "changes", "sheet"] } },
		args: { view: "comments" },
		presets: { Comments: {}, "Agent changes": { view: "changes" }, "Phone sheet": { view: "sheet" } },
	}),
];
