<script lang="ts">
	import ItemView from "#lib/items/ItemView.svelte";
	import ItemsBoard from "#lib/items/ItemsBoard.svelte";
	import ItemsList from "#lib/items/ItemsList.svelte";
	import { demoItemPage, demoList, ITEMS_NOW } from "../items-demo.ts";

	interface Props {
		view?: "list" | "board" | "item" | "split";
		state?: "ready" | "loading" | "deleted" | "not-found" | "failure" | "empty";
		tab?: string;
		phone?: boolean;
	}

	let { view = "list", state = "ready", tab = "plan", phone = false }: Props = $props();

	// A catalog story stands in for the page: it makes its demo state from the args.
	const lists = $derived(demoList(state === "empty"));
	const item = $derived(demoItemPage(state === "empty" ? "ready" : state, tab));
</script>

<div class="frame" class:phone data-items-story={view}>
	{#if view === "list" || view === "split"}
		<div class="main"><ItemsList list={lists.list} canCreate scopeName="Northport web" now={ITEMS_NOW} onpage={() => {}} /></div>
	{:else if view === "board"}
		<div class="main"><ItemsBoard board={lists.board} {phone} canCreate onopen={() => {}} /></div>
	{/if}
	{#if view === "item" || view === "split"}
		<div class="item" class:side={view === "split"}>
			<ItemView page={item} split={view === "split"} fullHref="#" childHref={() => "#"} ontab={(v) => item.setTab(v)} onclose={() => {}} {phone} />
		</div>
	{/if}
</div>

<style>
	.frame {
		display: flex;
		height: 620px;
		overflow: hidden;
		border: 1px solid var(--line);
		border-radius: var(--r-3);
		background: var(--bg);
	}
	.frame.phone {
		width: 390px;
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
