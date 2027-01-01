import { defineStory } from "../story.ts";
import SettingsKitStory from "./SettingsKitStory.svelte";

export default [
	defineStory({
		component: "SettingsNav",
		title: "SettingsNav",
		section: "settings",
		note: "the settings page's sidebar: a find field, then one labelled nav per level (You, Org, Project), with counts and a red dot on a section with a problem",
		render: SettingsKitStory,
		argTypes: { alert: { control: "boolean", label: "Section has an error" }, find: { control: "boolean", label: "Find field" } },
		args: { kind: "SettingsNav", alert: true, find: true },
		presets: { Default: {}, Clean: { alert: false }, "No find": { find: false } },
	}),
	defineStory({
		component: "UnsavedBar",
		title: "UnsavedBar",
		section: "settings",
		note: "a section that saves with a button: type in a field to see the count, Discard and Save; an error keeps Save disabled with its reason. Reads SettingsForm (settings-form.svelte.ts)",
		render: SettingsKitStory,
		argTypes: { invalid: { control: "boolean", label: "URL is wrong" } },
		args: { kind: "UnsavedBar", invalid: false },
		presets: { Default: {}, Invalid: { invalid: true } },
	}),
	defineStory({
		component: "DangerZone",
		title: "DangerZone",
		section: "settings",
		note: "the last group of a settings page: each destructive action plainly says what is lost; it opens a ConfirmDelete. Disabled with a reason for non-owners",
		render: SettingsKitStory,
		argTypes: { owner: { control: "boolean", label: "Owner" } },
		args: { kind: "DangerZone", owner: true },
		presets: { Owner: {}, Member: { owner: false } },
	}),
];
