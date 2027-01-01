<script lang="ts">
	import ItemView from "#lib/items/ItemView.svelte";
	import ItemsBoard from "#lib/items/ItemsBoard.svelte";
	import ItemsList from "#lib/items/ItemsList.svelte";
	import { StartWork } from "@yard/shared/ui";
	import { DEMO_LABELS, demoItemPage, demoList, demoWork, demoWorkItems, ITEMS_NOW } from "../items-demo.ts";
	import { ItemRepos } from "#lib/items/item-repos.svelte.ts";
	import { ItemLabels } from "#lib/items/item-labels.svelte.ts";

	interface Props {
		view?: "list" | "board" | "item" | "split";
		state?: "ready" | "loading" | "deleted" | "not-found" | "failure" | "empty";
		tab?: string;
		phone?: boolean;
		/** The head's repositories: `started` the box's (fixed), `pick` before work starts (the menu). */
		repos?: "started" | "pick";
	}

	let { view = "list", state = "ready", tab = "plan", phone = false, repos: reposView = "started" }: Props = $props();

	// A catalog story stands in for the page: it makes its demo state from the args.
	const lists = $derived(demoList(state === "empty", view === "board" ? undefined : demoWorkItems()));
	const item = $derived(demoItemPage(state === "empty" ? "ready" : state, tab));
	// The item's repositories, picked from two the project has (nothing is saved but the page's copy).
	const DEMO_REPOS = [{ id: "rep_web", fullName: "northport/web", slug: "web" }, { id: "rep_api", fullName: "northport/api", slug: "api" }];
	const repos = $derived(new ItemRepos({ mounted: async () => DEMO_REPOS, create: async (_o, _p, name) => ({ id: `rep_${name}`, fullName: `northport/${name}`, slug: name }), save: async (_id, repoIds) => ({ ...item.item!, repoIds }) }, () => (item.item ? { ...item.item, containerId: reposView === "pick" ? null : item.item.containerId, repoIds: item.item.repoIds?.length || reposView === "pick" ? (item.item.repoIds ?? []) : ["rep_web"] } : null), (next) => item.take(next)));
	// The item's labels, picked from the demo set (nothing is saved but the page's copy).
	const labels = $derived(
		new ItemLabels(
			{ list: async () => DEMO_LABELS, create: async (_o, body) => ({ id: `lbl_${body.name}`, ...body }), save: async (_id, ids) => ({ ...item.item!, labels: ids.map((id) => DEMO_LABELS.find((l) => l.id === id) ?? { id, name: id.replace(/^lbl_/, ""), color: 2 }) }) },
			() => item.item,
			(next) => item.take(next),
		),
	);
</script>

<div class="frame" class:phone data-items-story={view}>
	{#if view === "list" || view === "split"}
		<div class="main">
			<ItemsList list={lists.list} canCreate scopeName="Northport web" now={ITEMS_NOW} onpage={() => {}} workOf={demoWork} onaction={() => {}} onrowstart={phone ? () => {} : undefined}>
				{#snippet rowStart()}<StartWork agent="claude" account="Team" accounts={[{ agent: "claude", account: "Team" }, { agent: "codex", account: "Team" }]} />{/snippet}
			</ItemsList>
		</div>
	{:else if view === "board"}
		<div class="main"><ItemsBoard board={lists.board} {phone} canCreate onopen={() => {}} /></div>
	{/if}
	{#if view === "item" || view === "split"}
		<div class="item" class:side={view === "split"}>
			<ItemView page={item} {repos} {labels} reposOpen={reposView === "pick"} split={view === "split"} fullHref="#" childHref={() => "#"} ontab={(v) => item.setTab(v)} onclose={() => {}} {phone} />
		</div>
	{/if}
</div>

<style>
	.frame {
		display: flex;
		/* The list is a size container with no width of its own: the frame gives it the canvas's. */
		width: min(100%, 1040px);
		min-width: 720px;
		height: 620px;
		overflow: hidden;
		border: 1px solid var(--line);
		border-radius: var(--r-3);
		background: var(--bg);
	}
	.frame.phone {
		width: 390px;
		min-width: 0;
	}
	.main,
	.item {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
		overflow: auto;
	}
	.item.side {
		flex: none;
		width: 420px;
		border-left: 1px solid var(--line);
		background: var(--panel);
	}
</style>
