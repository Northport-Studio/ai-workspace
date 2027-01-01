<!--
	A prototype round's timeline (A45): one lane per track (Screens, Video, Voice, Music) with its clips as ranges, the
	time along the top and the playhead across. Clicking or dragging on a lane moves the playhead; a clip is selected
	with a click on it. Stateless: `PlayerState` holds the time.
-->
<script lang="ts">
	import type { ProtoTrack } from "@yard/shared/objects";
	import { Icon } from "@yard/shared/ui";
	import { axisTicks, span, TRACK_ICON, TRACK_WORDS } from "./player.svelte.ts";
	import { clock } from "./prototypes-list.svelte.ts";

	interface Props {
		tracks: readonly ProtoTrack[];
		duration: number;
		/** The playhead, in ms. */
		t: number;
		selected?: string | null;
		onseek?: (ms: number) => void;
		onselect?: (clipId: string) => void;
	}

	let { tracks, duration, t, selected = null, onseek, onselect }: Props = $props();

	const ticks = $derived(axisTicks(duration));
	const at = $derived(duration > 0 ? Math.min(1, t / duration) : 0);
	const TONE: Record<ProtoTrack["kind"], string> = { screen: "var(--o-prototype)", video: "var(--accent)", voice: "var(--warning)", music: "var(--success)" };

	function seekFrom(e: PointerEvent) {
		const lane = e.currentTarget as HTMLElement;
		const rect = lane.getBoundingClientRect();
		if (rect.width <= 0) return;
		onseek?.(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) * duration);
	}
	function down(e: PointerEvent) {
		if (e.button !== 0) return;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		seekFrom(e);
	}
	function move(e: PointerEvent) {
		if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) seekFrom(e);
	}
</script>

<div class="p-timeline tl" role="group" aria-label="Timeline" data-proto-timeline>
	<div class="p-tl-axis" onpointerdown={down} onpointermove={move} role="presentation">
		{#each ticks as tick (tick)}<span style:--x="{duration ? (tick / duration) * 100 : 0}%">{clock(tick)}</span>{/each}
	</div>
	{#each tracks as track (track.id)}
		<div class="p-tl-name" class:muted={track.muted} title={track.muted ? "Muted" : undefined}>
			<Icon name={TRACK_ICON[track.kind]} size="sm" />
			<span class="p-ell">{track.name ?? TRACK_WORDS[track.kind]}</span>
		</div>
		<div class="p-tl-lane" onpointerdown={down} onpointermove={move} role="presentation" data-proto-track={track.kind}>
			{#each track.clips as clip (clip.id)}
				{@const s = span(clip, duration)}
				<button
					type="button"
					class="p-tl-range clip"
					class:is-selected={selected === clip.id}
					style:--x="{s.x}%"
					style:--w="calc({s.w}% - 2px)"
					style:--c={TONE[track.kind]}
					title="{clip.name ?? clip.src} · {clock(clip.startMs)}–{clock(clip.startMs + clip.durationMs)}"
					onpointerdown={(e) => e.stopPropagation()}
					onclick={() => onselect?.(clip.id)}
					data-proto-clip={clip.id}>{clip.name ?? clip.src.split("/").at(-1)}</button
				>
			{/each}
		</div>
	{/each}
	<span class="p-tl-now now" style:--p={at} aria-hidden="true"></span>
</div>

<style>
	.tl {
		user-select: none;
	}
	.clip {
		border: 0;
		cursor: pointer;
		text-align: left;
		font: inherit;
		font-size: var(--text-sm);
	}
	.muted {
		opacity: 0.55;
	}
	/* Pane's playhead is placed by `--x` from the names column; here it follows the lanes' width. */
	.now {
		left: calc(140px + (100% - 140px) * var(--p));
	}
	.p-tl-axis,
	.p-tl-lane {
		cursor: col-resize;
	}
</style>
