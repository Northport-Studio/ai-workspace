import { defineStory } from "../story.ts";
import ItemsChangesStory from "./ItemsChangesStory.svelte";
import ItemsStory from "./ItemsStory.svelte";

export default [
	defineStory({
		component: "ItemsList",
		title: "Items",
		section: "app",
		note: "the Items app (W6, W8, W9): rows in status groups and columns with J/K, X, folds and quick add; the board with WIP limits and moves by hand; the item page's head and tabs, alone or in the list's split detail",
		render: ItemsStory,
		argTypes: {
			view: { control: "select", options: ["list", "board", "item", "split"], label: "View" },
			state: { control: "select", options: ["ready", "loading", "empty", "deleted", "not-found", "failure"], label: "State" },
			tab: { control: "select", options: ["conversation", "plan", "changes", "outputs", "preview", "terminals", "runs", "canvas", "more", "more:children"], label: "Tab" },
			phone: { control: "boolean", label: "Phone" },
			repos: { control: "select", options: ["started", "pick"], label: "Repositories" },
		},
		args: { view: "list", state: "ready", tab: "plan", phone: false, repos: "started" },
		presets: {
			List: {},
			Board: { view: "board" },
			"Split detail": { view: "split" },
			"Item page": { view: "item" },
			"Item repositories": { view: "item", repos: "pick" },
			"Item outputs": { view: "item", tab: "outputs" },
			"Item children": { view: "item", tab: "more:children" },
			"Setup failure": { view: "item", state: "failure" },
			Deleted: { view: "item", state: "deleted" },
			"Not found": { view: "item", state: "not-found" },
			Empty: { state: "empty" },
			"Board on a phone": { view: "board", phone: true },
			"List on a phone": { view: "list", phone: true },
			"Item on a phone": { view: "item", phone: true },
		},
	}),
	defineStory({
		component: "ChangesTab",
		title: "Item Changes",
		section: "app",
		note: "the item's Changes tab (W14, W15): a + in the diff's gutter comments on a line, threads hang under their lines (Send to agent posts one to the item's chat; Send N comments sends the rest), and the item's conflicts are listed over the diff and settled hunk by hunk in the conflict view",
		render: ItemsChangesStory,
		frame: { width: 1080, height: 680 },
		argTypes: { view: { control: "select", options: ["comments", "conflicts", "conflict"], label: "View" }, phone: { control: "boolean", label: "Phone" } },
		args: { view: "comments", phone: false },
		presets: { "Diff comments": {}, "Conflicts listed": { view: "conflicts" }, "Resolving a conflict": { view: "conflict" }, "On a phone": { phone: true } },
	}),
];
