<script lang="ts">
	/*
	 * The Plan page's bar for a cycle: ‹ and › step to the cycle before and after; under the name, its dates, the day
	 * of it, and how cycles repeat. On the right, Linked · n and Cycle settings. Built like the `bar` PageHeader.
	 */
	import type { CycleDto } from "@yard/shared/contract";
	import { Button, Icon, IconButton } from "@yard/shared/ui";
	import { range } from "./plan.svelte.ts";

	interface Props {
		cycle: CycleDto;
		/** "day 7 of 14", while it runs. */
		day: string | null;
		/** "Every 2 weeks, starting Monday", when a schedule made it. */
		repeats: string | null;
		linked: number;
		hasPrev: boolean;
		hasNext: boolean;
		onprev: () => void;
		onnext: () => void;
		onlinked: () => void;
		settingsHref: string;
		action?: import("svelte").Snippet;
	}
	let { cycle, day, repeats, linked, hasPrev, hasNext, onprev, onnext, onlinked, settingsHref, action }: Props = $props();

	const line = $derived([cycle.kind === "event" ? "Event" : null, range(cycle.startsOn, cycle.endsOn), day, cycle.scheduled && repeats ? `repeats ${repeats.charAt(0).toLowerCase()}${repeats.slice(1)}` : null, cycle.archivedAt ? "archived" : null].filter(Boolean).join(" · "));
</script>

<div class="flex flex-none items-center gap-3 border-b border-line bg-bg px-6 py-4 max-sm:gap-2 max-sm:px-4 max-sm:py-3 pane-compact:gap-2 pane-compact:px-3! pane-compact:py-1.5!" data-page-header="bar" data-plan-header>
	<IconButton label="Cycle before" size={28} disabled={!hasPrev} onclick={onprev} data-plan-prev><Icon name="chevron-left" size={16} /></IconButton>
	<div class="flex min-w-0 flex-col gap-0.5">
		<h1 class="m-0 truncate text-h2 font-semibold pane-compact:text-body" data-plan-cycle-name>{cycle.name}</h1>
		<p class="m-0 truncate text-small text-fg-muted max-sm:hidden pane-compact:hidden">{line}</p>
	</div>
	<IconButton label="Cycle after" size={28} disabled={!hasNext} onclick={onnext} data-plan-next><Icon name="chevron-right" size={16} /></IconButton>
	<span class="flex-1"></span>
	{#if action}{@render action()}{/if}
	<Button size="sm" variant="ghost" onclick={onlinked} data-plan-linked><Icon name="link" size={14} /><span class="pane-compact:sr-only">Linked · {linked}</span></Button>
	<Button size="sm" variant="ghost" href={settingsHref} data-plan-settings><Icon name="gear" size={14} /><span class="pane-compact:sr-only">Cycle settings</span></Button>
</div>
