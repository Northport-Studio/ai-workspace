import { defineStory } from "../story.ts";
import ItemsStory from "./ItemsStory.svelte";

export default [
	defineStory({
		component: "ItemsList",
		title: "Items",
		section: "app",
		note: "the Items app (W6, W8, W9): rows in status groups with J/K, X, folds and quick add; the board with WIP limits and moves by hand; the item page's head and tabs, alone or in the list's split detail",
		render: ItemsStory,
		argTypes: {
			view: { control: "select", options: ["list", "board", "item", "split"], label: "View" },
			state: { control: "select", options: ["ready", "loading", "empty", "deleted", "not-found", "failure"], label: "State" },
			tab: { control: "select", options: ["conversation", "plan", "changes", "outputs", "preview", "terminals", "runs", "canvas", "more", "more:children"], label: "Tab" },
			phone: { control: "boolean", label: "Phone" },
		},
		args: { view: "list", state: "ready", tab: "plan", phone: false },
		presets: {
			List: {},
			Board: { view: "board" },
			"Split detail": { view: "split" },
			"Item page": { view: "item" },
			"Item outputs": { view: "item", tab: "outputs" },
			"Item children": { view: "item", tab: "more:children" },
			"Setup failure": { view: "item", state: "failure" },
			Deleted: { view: "item", state: "deleted" },
			"Not found": { view: "item", state: "not-found" },
			Empty: { state: "empty" },
			"Board on a phone": { view: "board", phone: true },
		},
	}),
];
