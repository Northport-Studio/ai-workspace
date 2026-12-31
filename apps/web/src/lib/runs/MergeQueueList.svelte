<script lang="ts">
	/*
	 * One project's merge queue (W45, and Ready to ship under Items, W22): position, item, method, who queued it and
	 * its state, Retry on a failed one, Remove, and dragging a waiting item to another place (or Alt+↑/↓ on its
	 * grip). Items being worked on keep their place. Stateless: the order and the actions are `MergeQueues`'.
	 */
	import type { MergeQueue, MergeQueueItem } from "@yard/shared/contract";
	import { Button, EmptyState, Icon, IconButton } from "@yard/shared/ui";
	import { timeAgo } from "@yard/shared";
	import { inQueue, outOfQueue, stateWord } from "./merge-queue.svelte.ts";

	interface Props {
		queue: MergeQueue | undefined;
		/** The project's name, as the list's heading when several are shown. */
		title?: string | null;
		/** `<project>:<container>` an action waits on. */
		busy?: string | null;
		project: string;
		/** Where the queue's settings are (the project's settings, Merging). */
		settingsHref?: string | null;
		itemHref?: (item: MergeQueueItem) => string;
		phone?: boolean;
		onmove: (containerId: string, before: string | null) => void;
		onstep: (containerId: string, by: -1 | 1) => void;
		onretry: (containerId: string) => void;
		onremove: (containerId: string) => void;
		onpause?: () => void;
		onresume?: () => void;
	}

	let { queue, title = null, busy = null, project, settingsHref = null, itemHref, phone = false, onmove, onstep, onretry, onremove, onpause, onresume }: Props = $props();

	const now = Date.now();
	const active = $derived(inQueue(queue));
	const done = $derived(outOfQueue(queue));
	const METHOD = { squash: "Squash", merge: "Merge commit", rebase: "Rebase" } as const;
	const TONE: Partial<Record<MergeQueueItem["state"], string>> = { failed: "danger", merged: "success", merging: "info", checks: "info", resolving: "warning", preparing: "info", waiting: "info" };

	let dragging = $state<string | null>(null); // ui-state: the waiting item being dragged
	let over = $state<string | null>(null); // ui-state: the row the drag is over (it lands before it), "end" past the last

	function drop(before: string | null) {
		if (dragging && dragging !== before) onmove(dragging, before);
		dragging = null;
		over = null;
	}
	function grip(e: KeyboardEvent, id: string) {
		if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
			e.preventDefault();
			onstep(id, e.key === "ArrowUp" ? -1 : 1);
		}
	}
</script>

<section class="queue" data-merge-queue={project}>
	<header class="head">
		{#if title}<h2 class="name">{title}</h2>{/if}
		<span class="p-c3 p-num">{active.length} in the queue{queue?.waitForChecks ? " · waits for checks" : ""}</span>
		<span class="tools">
			{#if queue?.paused}
				<span class="p-badge warning"><Icon name="pause" class="p-i" />Paused{queue.paused.by ? ` by ${queue.paused.by.name}` : ""}</span>
				{#if onresume}<Button size="sm" icon="play" onclick={onresume} disabled={busy === `${project}:`}>Resume</Button>{/if}
			{:else if onpause && active.length}
				<Button size="sm" variant="ghost" icon="pause" onclick={onpause} disabled={busy === `${project}:`}>Pause</Button>
			{/if}
			{#if settingsHref}<a class="p-c3 settings" href={settingsHref}><Icon name="settings" class="p-i" />Queue settings</a>{/if}
		</span>
	</header>

	{#if !queue}
		<p class="p-c3 pad">Reading the queue…</p>
	{:else if !active.length && !done.length}
		<EmptyState title="The merge queue is empty" icon="list-ordered">Queue a Done item from Ready to ship, and it merges here, one after another.</EmptyState>
	{:else}
		<table class="p-table lined" aria-label={title ? `Merge queue of ${title}` : "Merge queue"}>
			<colgroup>
				<col style:width="28px" />
				<col style:width="40px" />
				<col />
				{#if !phone}<col style:width="112px" /><col style:width="120px" />{/if}
				<col style:width="148px" />
				<col style:width="96px" />
			</colgroup>
			<thead>
				<tr>
					<th><span class="sr">Move</span></th>
					<th class="r">#</th>
					<th>Item</th>
					{#if !phone}<th>Method</th><th>Queued by</th>{/if}
					<th>State</th>
					<th><span class="sr">Actions</span></th>
				</tr>
			</thead>
			<tbody>
				{#each active as item (item.id)}
					{@const movable = item.state === "queued"}
					<tr
						class={{ "drop-before": over === item.containerId && dragging !== item.containerId, dragging: dragging === item.containerId }}
						data-id={item.containerId}
						draggable={movable}
						ondragstart={(e) => {
							if (!movable) return;
							dragging = item.containerId;
							e.dataTransfer?.setData("text/plain", item.slug);
							if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
						}}
						ondragover={(e) => {
							if (!dragging || !movable) return;
							e.preventDefault();
							over = item.containerId;
						}}
						ondrop={(e) => {
							e.preventDefault();
							drop(item.containerId);
						}}
						ondragend={() => ((dragging = null), (over = null))}
					>
						<td>
							{#if movable}
								<button type="button" class="grip" aria-label="Move {item.title} (Alt+Up or Alt+Down)" onkeydown={(e) => grip(e, item.containerId)}><Icon name="grip-vertical" class="p-i" /></button>
							{:else}
								<Icon name="lock" class="p-i p-c3" label="Being worked on: keeps its place" />
							{/if}
						</td>
						<td class="r p-num">{item.position}</td>
						<td>
							<div class="p-cellstack">
								{#if itemHref}<a href={itemHref(item)}>{item.title || item.slug}</a>{:else}<span>{item.title || item.slug}</span>{/if}
								<span>{item.slug}{item.into ? ` → ${item.into}` : ""}{item.attempts > 1 ? ` · attempt ${item.attempts}` : ""}</span>
							</div>
						</td>
						{#if !phone}
							<td>{METHOD[item.method] ?? item.method}{item.closeAfter ? "" : " · keeps open"}</td>
							<td>{item.queuedBy?.name ?? "Autopilot"}</td>
						{/if}
						<td><span class={["p-badge", TONE[item.state] ?? ""]}>{#if item.state !== "queued"}<Icon name="loader-circle" class="p-i spin" />{/if}{stateWord(item.state)}</span></td>
						<td class="r">
							<IconButton label="Remove {item.title} from the queue" size={28} onclick={() => onremove(item.containerId)} disabled={busy === `${project}:${item.containerId}`}><Icon name="x" class="p-i" /></IconButton>
						</td>
					</tr>
				{/each}
				{#if dragging}
					<tr class={["end", { "drop-before": over === "end" }]} ondragover={(e) => (e.preventDefault(), (over = "end"))} ondrop={(e) => (e.preventDefault(), drop(null))}>
						<td colspan={phone ? 5 : 7} class="p-c3">Drop here to merge it last</td>
					</tr>
				{/if}
				{#each done as item (item.id)}
					<tr class="is-meta" data-id={item.containerId}>
						<td></td>
						<td></td>
						<td>
							<div class="p-cellstack">
								{#if itemHref}<a href={itemHref(item)}>{item.title || item.slug}</a>{:else}<span>{item.title || item.slug}</span>{/if}
								<span>{item.error ?? (item.finishedAt ? `${stateWord(item.state)} ${timeAgo(item.finishedAt, { now, round: Math.round })}` : item.slug)}</span>
							</div>
						</td>
						{#if !phone}
							<td>{METHOD[item.method] ?? item.method}</td>
							<td>{item.queuedBy?.name ?? "Autopilot"}</td>
						{/if}
						<td><span class={["p-badge", TONE[item.state] ?? ""]}>{#if item.state === "failed"}<Icon name="circle-alert" class="p-i" />{/if}{stateWord(item.state)}</span></td>
						<td class="r">
							{#if item.state === "failed"}
								<Button size="sm" icon="rotate-ccw" onclick={() => onretry(item.containerId)} disabled={busy === `${project}:${item.containerId}`}>Retry</Button>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</section>

<style>
	.queue {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.head {
		display: flex;
		align-items: center;
		gap: var(--s2);
		flex-wrap: wrap;
	}
	.name {
		margin: 0;
		font-size: var(--text-md);
		font-weight: 600;
	}
	.tools {
		display: flex;
		align-items: center;
		gap: var(--s2);
		margin-left: auto;
	}
	.settings {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		text-decoration: none;
	}
	.pad {
		padding: var(--s3);
	}
	table {
		width: 100%;
		table-layout: fixed;
	}
	.grip {
		display: grid;
		place-items: center;
		width: 24px;
		height: 24px;
		border: 0;
		border-radius: var(--r-2);
		background: none;
		color: var(--text-3);
		cursor: grab;
	}
	.grip:hover,
	.grip:focus-visible {
		background: var(--hover);
		color: var(--text);
	}
	tr.dragging {
		opacity: 0.5;
	}
	tr.drop-before > td {
		box-shadow: inset 0 2px 0 var(--accent);
	}
	a {
		color: inherit;
		text-decoration: none;
	}
	a:hover {
		color: var(--accent-text);
	}
	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
</style>
