<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import { axisTicks, fraction, laneItems, ms, pct, rangeBox, timelineMove, zoomRange, type TimeLike, type TimelineEvent, type TimelineLane, type TimelineRange, type TimelineSpot } from "./timeline.ts";

	interface Props {
		lanes: TimelineLane[];
		events?: TimelineEvent[];
		ranges?: TimelineRange[];
		start: TimeLike;
		end: TimeLike;
		/** Draws the live line. */
		now?: TimeLike;
		selected?: string;
		/** What the timeline shows, for assistive technology. */
		label?: string;
		/** + and - zoom by this factor; 0 fits every item. Without onZoom the keys do nothing. */
		zoom?: number;
		onZoom?: (start: number, end: number) => void;
		onSelect?: (id: string) => void;
		onHover?: (id: string | null) => void;
		/** The hovered item's tip body. */
		event?: Snippet<[TimelineEvent | TimelineRange]>;
		class?: string;
	}

	let { lanes, events = [], ranges = [], start, end, now, selected, label = "Timeline", zoom = 2, onZoom, onSelect, onHover, event, class: klass = "" }: Props = $props();

	let focus = $state<TimelineSpot>({ lane: 0, item: 0 }); // ui-state: the item with focus (one Tab stop)
	let hover = $state<string | null>(null); // ui-state: the item under the pointer or focus
	let root = $state<HTMLElement>(); // ui-state: to move focus

	const ticks = $derived(axisTicks(start, end));
	const perLane = $derived(lanes.map((l) => laneItems(l.id, events, ranges)));
	const focusId = $derived(perLane[focus.lane]?.[focus.item]?.id);
	const inView = (a: TimeLike, b: TimeLike = a) => ms(b) >= ms(start) && ms(a) <= ms(end);
	const hovered = $derived(hover ? (events.find((e) => e.id === hover) ?? ranges.find((r) => r.id === hover)) : undefined);

	function setHover(id: string | null) {
		hover = id;
		onHover?.(id);
	}

	function key(e: KeyboardEvent) {
		if (onZoom && (e.key === "+" || e.key === "=" || e.key === "-")) {
			e.preventDefault();
			const r = zoomRange(start, end, e.key === "-" ? 1 / zoom : zoom);
			onZoom(r.start, r.end);
			return;
		}
		if (onZoom && e.key === "0") {
			e.preventDefault();
			const times = [...events.map((x) => ms(x.at)), ...ranges.flatMap((x) => [ms(x.start), ms(x.end)])];
			if (!times.length) return;
			const a = Math.min(...times);
			const b = Math.max(...times);
			const pad = Math.max(1000, (b - a) * 0.05);
			onZoom(a - pad, b + pad);
			return;
		}
		if (e.key === "Enter" && focusId) {
			e.preventDefault();
			onSelect?.(focusId);
			return;
		}
		const next = timelineMove(
			e.key,
			focus,
			perLane.map((l) => l.length),
		);
		if (!next) return;
		e.preventDefault();
		focus = next;
		const id = perLane[next.lane]?.[next.item]?.id;
		setHover(id ?? null);
		queueMicrotask(() => root?.querySelector<HTMLElement>(`[data-tl-item="${id}"]`)?.focus());
	}
	const tone = (t?: string) => (t && t !== "accent" ? t : "");
</script>

<!-- The root is the composite widget: it holds the keys and is the Tab stop only while no item can take focus. -->
<!-- svelte-ignore a11y_interactive_supports_focus, a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="p-timeline {klass}" role="application" aria-label={label} aria-roledescription="timeline" tabindex={focusId ? undefined : 0} bind:this={root} onkeydown={key} data-timeline>
	<div class="p-tl-axis" aria-hidden="true">
		{#each ticks as t (t.at)}<span style="--x:{pct(fraction(t.at, start, end))}">{t.label}</span>{/each}
	</div>
	{#each lanes as lane (lane.id)}
		<div class="p-tl-name">{#if lane.icon}<Icon name={lane.icon as IconName} size={14} />{/if}<span class="truncate">{lane.label}</span></div>
		<div class="p-tl-lane" role="group" aria-label={lane.label} data-lane={lane.id}>
			{#each ranges.filter((r) => r.lane === lane.id && inView(r.start, r.end)) as r (r.id)}
				{@const box = rangeBox(r, start, end)}
				<button
					type="button"
					class="p-tl-range {tone(r.tone)}"
					class:is-selected={selected === r.id}
					style="--x:{box.x};--w:{box.w}"
					aria-label={r.label}
					tabindex={focusId === r.id ? 0 : -1}
					data-tl-item={r.id}
					onclick={() => onSelect?.(r.id)}
					onpointerenter={() => setHover(r.id)}
					onpointerleave={() => setHover(null)}
				></button>
			{/each}
			{#each events.filter((x) => x.lane === lane.id && inView(x.at)) as ev (ev.id)}
				<button
					type="button"
					class="p-tl-ev {tone(ev.tone)}"
					class:is-selected={selected === ev.id}
					style="--x:{pct(fraction(ev.at, start, end))}"
					aria-label={ev.label}
					tabindex={focusId === ev.id ? 0 : -1}
					data-tl-item={ev.id}
					onclick={() => onSelect?.(ev.id)}
					onpointerenter={() => setHover(ev.id)}
					onpointerleave={() => setHover(null)}
				></button>
			{/each}
			{#if hovered && hovered.lane === lane.id}
				{@const x = "at" in hovered ? fraction(hovered.at, start, end) : fraction(hovered.start, start, end)}
				<div class="p-chart-tip is-open" style="left:{pct(Math.min(Math.max(x, 0.1), 0.9))};top:26px;transform:translateX(-50%)" role="status">
					{#if event}{@render event(hovered)}{:else}{hovered.label}{/if}
				</div>
			{/if}
		</div>
	{/each}
	{#if now !== undefined && inView(now)}
		<div class="p-tl-now" style="--x:calc((100% - 140px) * {fraction(now, start, end)})" aria-label="Now"></div>
	{/if}
</div>
