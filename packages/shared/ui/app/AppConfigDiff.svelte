<script lang="ts" module>
	export interface AppConfigDiffLine {
		op: "+" | "-";
		/** The field: `start`, `port`, `uses`, `env`, … */
		key: string;
		text: string;
	}

	export interface AppConfigDiffItem {
		id: string;
		name: string;
		/** `add`: a new app (A); `change`: a changed one (M). */
		kind: "add" | "change";
		/** "new service · WebSocket gateway for live messages". */
		summary?: string;
		lines: AppConfigDiffLine[];
		/** Names of secrets it brings, never values. */
		secrets?: string[];
	}
</script>

<script lang="ts">
	/*
	 * App changes an agent proposed, each as a diff against the config that applies now: A for a new app, M for a changed
	 * one, its fields as + / − lines in a code box, and Apply / Reject when the callbacks are given.
	 */
	import Button from "../Button.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		items: AppConfigDiffItem[];
		/** The item being applied or rejected. */
		busy?: string | null;
		/** Left out: no buttons (a viewer). */
		onapply?: (id: string) => void;
		onreject?: (id: string) => void;
	}

	let { items, busy = null, onapply, onreject }: Props = $props();

	const width = $derived(Math.max(4, ...items.flatMap((item) => item.lines.map((line) => line.key.length))));
</script>

<ul class="m-0 flex list-none flex-col gap-4 p-0" data-app-config-diff>
	{#each items as item (item.id)}
		<li class="flex min-w-0 flex-col gap-2" data-app-diff-item={item.id} data-app-diff-kind={item.kind}>
			<div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
				<span
					class={cx("inline-grid size-5 flex-none place-items-center rounded-(--r-2) font-mono text-(length:--text-sm)/(--lh) font-bold", item.kind === "add" ? "bg-ok-bg text-ok-text" : "bg-warn-bg text-warn-text")}
					title={item.kind === "add" ? "New app" : "Changed app"}>{item.kind === "add" ? "A" : "M"}</span
				>
				<span class="text-(length:--text-md)/(--lh) font-semibold text-fg">{item.name}</span>
				{#if item.summary}<span class="min-w-0 flex-1 basis-[200px] text-(length:--text-sm)/(--lh) text-(--text-2)">{item.summary}</span>{:else}<span class="flex-1"></span>{/if}
				{#if onapply || onreject}
					<span class="flex flex-none items-center gap-1.5">
						{#if onreject}<Button variant="secondary" size="sm" disabled={!!busy} loading={busy === `reject:${item.id}`} onclick={() => onreject(item.id)}>Reject</Button>{/if}
						{#if onapply}<Button variant="secondary" size="sm" disabled={!!busy} loading={busy === `apply:${item.id}`} onclick={() => onapply(item.id)}>Apply</Button>{/if}
					</span>
				{/if}
			</div>
			{#if item.lines.length}
				<div class="overflow-x-auto rounded-(--r-2) border border-line py-1 font-mono text-(length:--text-sm)/(--lh)" style:--key-w="{width}ch">
					{#each item.lines as line, i (i)}
						<div class={cx("flex min-w-max gap-3 px-3 py-0.5", line.op === "+" ? "bg-ok-bg text-fg" : "bg-danger-bg text-fg")} data-app-diff-line={line.op}>
							<span class={cx("w-3 flex-none", line.op === "+" ? "text-ok-text" : "text-danger-text")} aria-label={line.op === "+" ? "added" : "removed"}>{line.op === "+" ? "+" : "−"}</span>
							<span class="w-[var(--key-w)] flex-none text-(--text-2)">{line.key}</span>
							<span class="whitespace-pre">{line.text}</span>
						</div>
					{/each}
				</div>
			{:else}
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">No change to its config.</p>
			{/if}
			{#if item.secrets?.length}
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Secrets it needs: <span class="font-mono text-fg">{item.secrets.join(", ")}</span> (names only; values are set on the Apps page)</p>
			{/if}
		</li>
	{/each}
</ul>
