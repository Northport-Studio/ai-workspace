<script lang="ts">
	// The Runs app's pages as links in a page's bar (W41, W44, W45): Overview, Chats, Running, Tests, Merge queue. The address keeps the
	// range (`?range=`) from page to page.
	interface Props {
		org: string;
		scope: string;
		current: "overview" | "chats" | "running" | "tests" | "merge-queue" | null;
		/** `?range=…` to carry over, if any. */
		range?: string | null;
		/** After the tabs, at the end of the row. */
		trailing?: import("svelte").Snippet;
	}

	let { org, scope, current, range = null, trailing }: Props = $props();

	const TABS = [
		{ value: "overview", label: "Overview", path: "runs" },
		{ value: "chats", label: "Chats", path: "runs/chats" },
		{ value: "running", label: "Running", path: "runs/running" },
		{ value: "tests", label: "Tests", path: "runs/tests" },
		{ value: "merge-queue", label: "Merge queue", path: "runs/merge-queue" },
	] as const;
	const q = $derived(range ? `?range=${encodeURIComponent(range)}` : "");
</script>

<nav class="p-tabs" aria-label="Runs">
	{#each TABS as tab (tab.value)}
		<a class={["p-tab", tab.value === current && "on"]} href="/{org}/{scope}/{tab.path}{tab.value === 'merge-queue' || tab.value === 'running' || tab.value === 'chats' ? '' : q}" aria-current={tab.value === current ? "page" : undefined}>{tab.label}</a>
	{/each}
	{#if trailing}<span class="y-tabs-end">{@render trailing()}</span>{/if}
</nav>

<style>
	.p-tab {
		text-decoration: none;
	}
	.y-tabs-end {
		margin-left: auto;
		display: flex;
		align-items: center;
		gap: var(--s1);
	}
</style>
