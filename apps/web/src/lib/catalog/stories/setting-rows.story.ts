import { defineStory } from "../story.ts";
import SettingRowsStory from "./SettingRowsStory.svelte";

export default defineStory({
	component: "SettingRows",
	title: "Settings rows",
	section: "settings",
	note: "Pane's .p-setting rows as Settings → General and People draw them: text left, control right; in a group 600px wide or less a row stacks (the control under its text), a lone switch stays on the right",
	render: SettingRowsStory,
	surface: "deep",
	argTypes: { page: { control: "select", options: ["General", "People"], label: "Page" } },
	args: { page: "General" },
	presets: { General: {}, People: { page: "People" } },
});
