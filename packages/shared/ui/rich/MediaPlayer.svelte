<script lang="ts" module>
	export interface MediaChapter {
		/** Seconds. */
		at: number;
		label: string;
	}
	export interface MediaMarker {
		at: number;
		label?: string;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import { clock, mediaKey } from "./keys.ts";

	interface Props {
		src?: string;
		kind?: "audio" | "video";
		chapters?: MediaChapter[];
		/** Comment markers on the scrub bar. */
		markers?: MediaMarker[];
		/** A WebVTT track. */
		captions?: string;
		/** Waveform bar heights 0..1 for audio. */
		wave?: number[];
		/** Length in seconds before the media loads (or with no `src`, for a still). */
		duration?: number;
		/** Start position, seconds. */
		time?: number;
		label?: string;
		onTime?: (t: number) => void;
		onPlay?: () => void;
		onPause?: () => void;
		/** Drawn over the video stage. */
		overlay?: Snippet;
		class?: string;
	}

	let {
		src,
		kind = "video",
		chapters = [],
		markers = [],
		captions,
		wave = [],
		duration: given = 0,
		time = 0,
		label = "Media player",
		onTime,
		onPlay,
		onPause,
		overlay,
		class: klass = "",
	}: Props = $props();

	let media = $state<HTMLMediaElement | null>(null); // ui-state: the element the bar drives
	let box = $state<HTMLElement | null>(null); // ui-state: the player, for fullscreen
	let paused = $state(true); // ui-state: mirrors the element
	let muted = $state(false); // ui-state: mirrors the element
	let current = $state(0); // ui-state: mirrors the element's currentTime
	let length = $state(0); // ui-state: mirrors the element's duration
	let buffering = $state(false); // ui-state: the element is waiting for data
	let cc = $state(false); // ui-state: captions shown

	$effect(() => {
		if (!src) current = time;
	});

	const total = $derived(length || given);
	const pct = (t: number) => (total ? Math.max(0, Math.min(100, (t / total) * 100)) : 0);
	const chapter = $derived(chapters.findLastIndex((c) => c.at <= current));

	function seek(to: number) {
		const t = Math.max(0, Math.min(total || to, to));
		if (media) media.currentTime = t;
		current = t;
		onTime?.(t);
	}

	function toggle() {
		if (!media) return;
		if (media.paused) void media.play();
		else media.pause();
	}

	function setCaptions(on: boolean) {
		cc = on;
		const track = media?.textTracks?.[0];
		if (track) track.mode = on ? "showing" : "hidden";
	}

	function key(e: KeyboardEvent) {
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		const a = mediaKey(e.key);
		if (!a) return;
		e.preventDefault();
		if (a.kind === "toggle") toggle();
		else if (a.kind === "seek") seek(current + a.by);
		else if (a.kind === "mute" && media) media.muted = !media.muted;
		else if (a.kind === "captions") setCaptions(!cc);
		else if (a.kind === "fullscreen") fullscreen();
	}

	function fullscreen() {
		if (kind !== "video" || !box) return;
		if (document.fullscreenElement) void document.exitFullscreen();
		else void box.requestFullscreen?.();
	}

	function scrub(e: PointerEvent) {
		if (e.type === "pointerdown") (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		else if (!(e.buttons & 1)) return;
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
		seek(((e.clientX - r.left) / r.width) * total);
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	bind:this={box}
	class="p-player {klass}"
	role="group"
	aria-label={label}
	data-state={buffering ? "buffering" : paused ? "paused" : "playing"}
	onkeydown={key}
>
	{#if kind === "video"}
		<div class="p-player-stage">
			{#if src}
				<!-- svelte-ignore a11y_media_has_caption -->
				<video
					bind:this={media}
					{src}
					class="absolute inset-0 size-full"
					onplay={() => ((paused = false), onPlay?.())}
					onpause={() => ((paused = true), onPause?.())}
					ontimeupdate={() => media && ((current = media.currentTime), onTime?.(current))}
					ondurationchange={() => media && (length = media.duration)}
					onvolumechange={() => media && (muted = media.muted)}
					onwaiting={() => (buffering = true)}
					onplaying={() => (buffering = false)}
					onclick={toggle}
				>
					{#if captions}<track kind="captions" src={captions} default={cc} />{/if}
				</video>
			{/if}
			{#if buffering}
				<Icon name="loader-circle" size={24} class="p-i absolute top-1/2 left-1/2 -mt-3 -ml-3 animate-spin text-(--media-text)" />
			{/if}
			{@render overlay?.()}
		</div>
	{:else}
		{#if src}
			<audio
				bind:this={media}
				{src}
				onplay={() => ((paused = false), onPlay?.())}
				onpause={() => ((paused = true), onPause?.())}
				ontimeupdate={() => media && ((current = media.currentTime), onTime?.(current))}
				ondurationchange={() => media && (length = media.duration)}
				onvolumechange={() => media && (muted = media.muted)}
				onwaiting={() => (buffering = true)}
				onplaying={() => (buffering = false)}
			></audio>
		{/if}
		{#if wave.length}
			<div class="p-wave mx-2 mt-2" aria-hidden="true">
				{#each wave as h, i (i)}
					<i class:on={pct(current) >= ((i + 1) / wave.length) * 100} style="--h:{Math.round(Math.max(0.05, h) * 100)}%"></i>
				{/each}
			</div>
		{/if}
	{/if}
	<div class="p-player-bar">
		<button type="button" class="p-ib" aria-label={paused ? "Play" : "Pause"} aria-keyshortcuts="Space K" onclick={toggle} disabled={!src}>
			<Icon name={paused ? "play" : "pause"} size={16} class="p-i" />
		</button>
		<span>{clock(current)}</span>
		<div
			class="p-scrub"
			style="--v:{pct(current)}%"
			role="slider"
			tabindex="0"
			aria-label="Seek"
			aria-valuemin={0}
			aria-valuemax={Math.round(total)}
			aria-valuenow={Math.round(current)}
			aria-valuetext={`${clock(current)} of ${clock(total)}`}
			onpointerdown={scrub}
			onpointermove={scrub}
		>
			{#each chapters as c, i (i)}{#if c.at > 0}<i style="--x:{pct(c.at)}%"></i>{/if}{/each}
			{#each markers as m, i (i)}<b style="--x:{pct(m.at)}%" title={m.label}></b>{/each}
		</div>
		<span class="p-c3">{clock(total)}</span>
		<button type="button" class="p-ib" aria-label={muted ? "Unmute" : "Mute"} aria-pressed={muted} onclick={() => media && (media.muted = !media.muted)}>
			<Icon name={muted ? "volume-x" : "volume-2"} size={16} class="p-i" />
		</button>
		{#if captions}
			<button type="button" class="p-ib" aria-label="Captions" aria-pressed={cc} onclick={() => setCaptions(!cc)}>
				<Icon name="captions" size={16} class="p-i" />
			</button>
		{/if}
		{#if kind === "video"}
			<button type="button" class="p-ib" aria-label="Full screen" onclick={fullscreen}>
				<Icon name="maximize-2" size={16} class="p-i" />
			</button>
		{/if}
	</div>
	{#if chapters.length}
		<div class="p-player-chapters">
			{#each chapters as c, i (i)}
				{@const end = chapters[i + 1]?.at ?? total}
				<span class:on={i === chapter} style="--w:{Math.max(1, end - c.at)}">
					<button type="button" class="contents" onclick={() => seek(c.at)}>{c.label}</button>
				</span>
			{/each}
		</div>
	{/if}
</div>
