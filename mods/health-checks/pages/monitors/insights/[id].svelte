<script lang="ts">
	/*
	 * Where an insight board used to be. Insight boards became stats on boards: each one is a tab of the board
	 * "Stats", with a stat block per card. This address opens that tab.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	/** The address this page is at, read by the page slot (`[id]` in its file name is `params.id`). */
	let { params }: { params: Record<string, string | undefined> } = $props();
	import { Button, EmptyState, Spinner } from "@yard/shared/ui";
	import { api, unwrap } from "@yard/web/lib/api.ts";
	import { tabHref } from "@yard/web/lib/workspace/places.ts";
	import { useShell } from "@yard/web/lib/workspace/shell.ts";

	const shell = useShell();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	/** Why there is no tab to open: the board is gone, or it has not been moved to a tab yet. */
	let problem = $state<"missing" | "waiting" | null>(null);

	$effect(() => untrack(() => shell.setView("monitors")));
	$effect(() => {
		const id = params.id ?? "";
		const home = base;
		let stale = false;
		problem = null;
		void unwrap(api.GET("/v1/insights/boards/{id}", { params: { path: { id } } })).then(
			(board) => {
				if (stale) return;
				// A board that is not a tab's holder yet is moved when the runner is next online.
				if (!board.holder) return void (problem = "waiting");
				void goto(tabHref(home, board.sheetId), { replaceState: true });
			},
			() => {
				if (!stale) problem = "missing";
			},
		);
		return () => {
			stale = true;
		};
	});
</script>

<svelte:head><title>Stats · {shell.workspace.name} · Yard</title></svelte:head>

<div class="grid min-h-0 flex-1 place-items-center p-6" data-view="monitors" data-insight-redirect={problem ?? "opening"}>
	{#if problem === null}
		<span class="flex items-center gap-2 text-body text-fg-muted" role="status"><Spinner size={14} />Opening the tab this insight board became.</span>
	{:else}
		<EmptyState title={problem === "missing" ? "This insight board is gone" : "This insight board is not a tab yet"} size="page">
			{problem === "missing"
				? "It was deleted, or it is not in this workspace. Stats are blocks on canvases now: add one with Add, then Stat."
				: "Insight boards became stats on boards. This one is moved to a tab of the board Stats the next time the workspace's computer is online."}
			{#snippet action()}<Button variant="secondary" href={base}>Open it</Button>{/snippet}
		</EmptyState>
	{/if}
</div>
