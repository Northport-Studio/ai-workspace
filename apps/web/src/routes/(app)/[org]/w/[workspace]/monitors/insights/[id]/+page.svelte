<script lang="ts">
	/* An insight board: ask it a question in plain words; each answer is a card that refreshes on its own. */
	import { onDestroy, untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { InsightCard as Card, InsightViz } from "@yard/shared/contract";
	import { Button, ConfirmDialog, EmptyState, Icon, IconButton, InsightCard, Menu, MenuDivider, MenuItem, Select, Spinner } from "@yard/shared/ui";
	import { InsightBoardState } from "#lib/monitors/insight-board.svelte.ts";
	import MonitorsRow from "#lib/monitors/MonitorsRow.svelte";
	import { monitorsOf } from "#lib/monitors/store.svelte.ts";
	import { useShell } from "#lib/workspace/shell.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	const shell = useShell();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const store = $derived(monitorsOf(shell.workspace.id));
	const canEdit = $derived(shell.workspace.role !== "viewer");
	let boardState = $state.raw<InsightBoardState | null>(null);
	$effect(() => {
		const id = page.params.id ?? "";
		const s = store;
		untrack(() => {
			boardState?.destroy();
			boardState = new InsightBoardState(s, id, (text, tone) => shell.toast(text, tone));
		});
	});
	onDestroy(() => boardState?.destroy());
	$effect(() => untrack(() => shell.setView("monitors")));

	const board = $derived(boardState?.board);
	const cards = $derived([...(board?.cards ?? [])].sort((a, b) => a.position - b.position));
	let cardMenu = $state.raw<{ card: Card; anchor: HTMLElement } | null>(null);
	let moreAnchor = $state<HTMLElement | null>(null);
	let confirmDelete = $state(false);
	const VIZ: { value: InsightViz; label: string }[] = [
		{ value: "stat", label: "Number" },
		{ value: "line", label: "Line" },
		{ value: "bar", label: "Bars" },
		{ value: "table", label: "Table" },
	];
	/** A wide card for a table or a chart, a narrow one for a single number: the board is not a grid of the same card. */
	const wide = (card: Card) => card.viz === "table" || card.viz === "line";
	async function remove() {
		confirmDelete = false;
		if (await boardState?.remove()) void goto(`${base}/monitors?section=insights`);
	}
</script>

<svelte:head><title>{board?.name ?? "Insights"} · Monitors · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="insight-board">
	<MonitorsRow {base} section="insights" back>
		{#if board && boardState}
			<h1 class="m-0 min-w-0 truncate text-body font-semibold">{board.name}</h1>
			<span class="ml-auto flex flex-none items-center gap-2">
				<span class="text-small text-fg-muted max-md:hidden">{board.lastRefreshedAt ? `Refreshed ${relativeTime(board.lastRefreshedAt)}` : "Not refreshed yet"}</span>
				{#if canEdit}<Button variant="secondary" size="sm" loading={boardState.refreshing} onclick={() => boardState?.refresh()}><Icon name="refresh" size={16} /><span class="max-sm:sr-only">Refresh</span></Button>{/if}
				<IconButton label="More" onclick={(e) => (moreAnchor = moreAnchor ? null : (e.currentTarget as HTMLElement))}><Icon name="dots" size={18} /></IconButton>
			</span>
		{/if}
	</MonitorsRow>
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		{#if !boardState || board === undefined}
			<div class="grid h-full place-items-center"><Spinner size={18} /></div>
		{:else if board === null}
			<div class="p-6"><EmptyState title="This insight board is gone" size="page">It was deleted, or it is not in this workspace.</EmptyState></div>
		{:else}
			<div class="mx-auto flex w-full max-w-[1240px] flex-col gap-6 p-6 max-sm:p-4">
				{#if canEdit}
					<form class="flex flex-col gap-2" onsubmit={(e) => (e.preventDefault(), void boardState?.ask())}>
						<div class="flex items-center gap-2 rounded-panel border border-gray-9 bg-surface p-1.5 pl-3">
							<Icon name="chat" size={16} class="flex-none text-fg-muted" />
							<input class="h-9 min-w-0 flex-1 border-none bg-transparent text-body text-fg placeholder:text-fg-muted" placeholder="Ask a question, such as: which payment methods failed most this week?" aria-label="Ask the board a question" value={boardState.question} oninput={(e) => boardState && (boardState.question = e.currentTarget.value)} data-insight-ask />
							<Button variant="primary" size="sm" type="submit" loading={boardState.asking} disabled={boardState.question.trim().length < 3}>Ask</Button>
						</div>
						<span class="text-small text-fg-muted">Your own agent account writes one read-only SELECT; it runs on this workspace's runner and the answer becomes a card.</span>
						{#if boardState.askError}<span class="text-small text-danger-text" role="alert">{boardState.askError}</span>{/if}
					</form>
				{/if}
				{#if cards.length === 0}
					<EmptyState title="No cards yet" size="page">Ask the board a question about its database. Each answer is kept as a card and refreshed {board.refreshMinutes ? `every ${board.refreshMinutes >= 60 ? `${Math.round(board.refreshMinutes / 60)} h` : `${board.refreshMinutes} min`}` : "when you press Refresh"}.</EmptyState>
				{:else}
					<div class="grid grid-cols-3 gap-4 max-lg:grid-cols-2 max-sm:grid-cols-1" data-insight-cards>
						{#each cards as card (card.id)}
							<div class={["flex min-w-0 flex-col gap-2 rounded-panel border border-line p-4", wide(card) ? "col-span-2 max-sm:col-span-1" : ""]} data-card={card.id}>
								<InsightCard
									title={card.title}
									question={card.question}
									viz={card.viz}
									mapping={card.mapping}
									result={card.latest?.result ?? null}
									error={card.latest?.error}
									trend={card.trend}
									sql={card.sql}
									when={card.latest ? relativeTime(card.latest.takenAt) : undefined}
									tag={boardState.fresh === card.id ? "New answer" : undefined}
								/>
								{#if canEdit}
									<div class="flex justify-end"><Button variant="ghost" size="sm" onclick={(e) => (cardMenu = { card, anchor: e.currentTarget as HTMLElement })}>Change card</Button></div>
								{/if}
							</div>
						{/each}
					</div>
				{/if}
			</div>
		{/if}
	</div>
</div>

{#if cardMenu}
	{@const card = cardMenu.card}
	<Menu anchor={cardMenu.anchor} placement="bottom-end" width={220} label="Card" onclose={() => (cardMenu = null)}>
		{#each VIZ as viz (viz.value)}
			<MenuItem checked={card.viz === viz.value} onselect={() => boardState?.setViz(card, viz.value)}>Show as {viz.label.toLowerCase()}</MenuItem>
		{/each}
		<MenuDivider />
		<MenuItem onselect={() => boardState?.move(card, -1)}>Move earlier</MenuItem>
		<MenuItem onselect={() => boardState?.move(card, 1)}>Move later</MenuItem>
		<MenuDivider />
		<MenuItem tone="danger" onselect={() => boardState?.removeCard(card)}>Remove card</MenuItem>
	</Menu>
{/if}

{#if moreAnchor && board}
	<Menu anchor={moreAnchor} placement="bottom-end" width={260} label="Insight board" onclose={() => (moreAnchor = null)}>
		{#if canEdit}
			{#each [{ m: 15, l: "Refresh every 15 min" }, { m: 60, l: "Refresh hourly" }, { m: 1440, l: "Refresh daily" }, { m: null, l: "Refresh by hand" }] as option (option.l)}
				<MenuItem checked={board.refreshMinutes === option.m} onselect={() => boardState?.setRefresh(option.m)}>{option.l}</MenuItem>
			{/each}
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => (confirmDelete = true)}>Delete board…</MenuItem>
		{:else}
			<MenuItem onselect={() => void goto(`${base}/monitors?section=insights`)}>Back to insights</MenuItem>
		{/if}
	</Menu>
{/if}
{#if confirmDelete && board}
	<ConfirmDialog title={`Delete "${board.name}"?`} body="Its cards and their answers go with it. The database stays connected." confirmLabel="Delete board" tone="danger" onconfirm={remove} oncancel={() => (confirmDelete = false)} />
{/if}
