<!--
	The prototype player (A45): the screen at the playhead, as its picture or live (its page in a sandboxed frame that
	may run its scripts but never reaches Yard: no same origin, no referrer), the video and the recordings of the round
	played along, the stage's badges (what plays, "Step 3 of 5 · record.html"), and the bar: play, back, on, the time,
	the scrubber with a tick per screen, Live, Phone and Full screen. The chapters under it are the screens. Stateless:
	`PlayerState` holds the time and what is read.
-->
<script lang="ts">
	import type { ProtoClip, ProtoTrack } from "@yard/shared/objects";
	import { Icon, Spinner } from "@yard/shared/ui";
	import { span, type ClipMedia } from "./player.svelte.ts";
	import { clock } from "./prototypes-list.svelte.ts";

	interface Props {
		/** The screen at the playhead. */
		screen: ProtoClip | null;
		screens: readonly ProtoClip[];
		/** What plays on the other tracks at the playhead. */
		playing: readonly { track: ProtoTrack; clip: ProtoClip }[];
		media: Readonly<Record<string, ClipMedia>>;
		t: number;
		duration: number;
		paused: boolean;
		live?: boolean;
		phone?: boolean;
		ontoggle?: () => void;
		onseek?: (ms: number) => void;
		onnext?: () => void;
		onprev?: () => void;
		onlive?: (live: boolean) => void;
		onphone?: (phone: boolean) => void;
		onkey?: (e: KeyboardEvent) => void;
		/** A marker on the scrub per comment, at its moment (percent of the round). */
		markers?: readonly { id: string; x: number; label: string }[];
		onmarker?: (id: string) => void;
		/** Over the stage, top left: what plays with the screen and which step it is (`stageBadges`). */
		badges?: readonly string[];
	}

	let { screen, screens, playing, media, t, duration, paused, live = false, phone = false, ontoggle, onseek, onnext, onprev, onlive, onphone, onkey, markers = [], onmarker, badges = [] }: Props = $props();

	let root: HTMLElement | undefined;

	/** Full screen is the browser's own: the player fills the screen until Esc. */
	function fullscreen() {
		if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
		else void root?.requestFullscreen?.().catch(() => {});
	}

	const shown = $derived(screen ? media[screen.id] : undefined);
	const picture = $derived(phone && shown?.phone ? shown.phone : (shown?.url ?? null));
	const page = $derived(screen?.kind === "html" && live ? (shown?.html ?? null) : null);
	const progress = $derived(duration > 0 ? Math.min(100, (t / duration) * 100) : 0);
	const video = $derived(playing.find((p) => p.clip.kind === "video") ?? null);
	const sounds = $derived(playing.filter((p) => p.clip.kind === "audio"));
	const transcript = $derived(sounds.find((p) => p.track.kind === "voice" && p.clip.transcript)?.clip.transcript ?? null);

	/** Keeps a recording at the playhead: playing while the player plays, put back when it drifts. */
	function follow(el: HTMLMediaElement, at: { offset: number; paused: boolean }) {
		const apply = (next: { offset: number; paused: boolean }) => {
			if (Math.abs(el.currentTime - next.offset) > 0.35) el.currentTime = Math.max(0, next.offset);
			if (next.paused && !el.paused) el.pause();
			else if (!next.paused && el.paused) void el.play().catch(() => {});
		};
		apply(at);
		return { update: apply, destroy: () => el.pause() };
	}

	function scrub(e: PointerEvent) {
		const bar = e.currentTarget as HTMLElement;
		if (e.type === "pointerdown") bar.setPointerCapture(e.pointerId);
		else if (!bar.hasPointerCapture(e.pointerId)) return;
		const rect = bar.getBoundingClientRect();
		if (rect.width > 0) onseek?.(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) * duration);
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="p-player player" tabindex="0" role="region" aria-label="Prototype player" onkeydown={onkey} data-proto-player data-live={live || undefined} bind:this={root}>
	<div class="p-player-stage stage" class:phone>
		{#if badges.length}
			<div class="badges" data-proto-stage-badges>
				{#each badges as b (b)}<span class="p-badge">{b}</span>{/each}
			</div>
		{/if}
		{#if !screen}
			<div class="empty p-c3">No screen at this point of the round.</div>
		{:else if shown?.error}
			<div class="empty"><Icon name="triangle-alert" /> {shown.error}</div>
		{:else if page}
			<iframe class="frame" title={screen.name ?? "Screen"} sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc={page} data-proto-frame></iframe>
		{:else if picture}
			<img class="shot" src={picture} alt={screen.name ?? "Screen"} />
		{:else if shown}
			<div class="empty p-c3">{screen.kind === "html" ? "This page has no picture: turn on Live to see it." : "No picture."}</div>
		{:else}
			<div class="empty"><Spinner size="sm" /></div>
		{/if}
		{#if video && media[video.clip.id]?.url}
			<!-- svelte-ignore a11y_media_has_caption -->
			<video class="pip" src={media[video.clip.id]!.url!} muted={video.track.muted} playsinline use:follow={{ offset: (t - video.clip.startMs) / 1000, paused }}></video>
		{/if}
		{#if transcript}<div class="caption">{transcript}</div>{/if}
	</div>
	{#each sounds as s (s.clip.id)}
		{#if media[s.clip.id]?.url}<audio src={media[s.clip.id]!.url!} use:follow={{ offset: (t - s.clip.startMs) / 1000, paused }}></audio>{/if}
	{/each}
	<div class="p-player-bar">
		<button type="button" class="p-ib sm" aria-label="Back a screen" title="Back a screen (←)" onclick={() => onprev?.()}><Icon name="chevron-left" size="sm" /></button>
		<button type="button" class="p-ib sm" aria-label={paused ? "Play" : "Pause"} title="{paused ? 'Play' : 'Pause'} (Space)" onclick={() => ontoggle?.()} data-proto-play><Icon name={paused ? "play" : "pause"} size="sm" /></button>
		<button type="button" class="p-ib sm" aria-label="On a screen" title="On a screen (→)" onclick={() => onnext?.()}><Icon name="chevron-right" size="sm" /></button>
		<span>{clock(t)}</span>
		<div class="p-scrub scrub" style:--v="{progress}%" role="slider" tabindex="-1" aria-label="Playhead" aria-valuemin={0} aria-valuemax={duration} aria-valuenow={Math.round(t)} aria-valuetext={clock(t)} onpointerdown={scrub} onpointermove={scrub}>
			{#each screens.slice(1) as s (s.id)}<i style:--x="{span(s, duration).x}%"></i>{/each}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			{#each markers as m (m.id)}<b style:--x="{m.x}%" title={m.label} onpointerdown={(e) => e.stopPropagation()} onclick={() => onmarker?.(m.id)} data-proto-marker></b>{/each}
		</div>
		<span class="p-c3">{clock(duration)}</span>
		{#if screen?.kind === "html"}
			<button type="button" class="p-ib sm" class:on={live} aria-pressed={live} aria-label="Live page" title={live ? "Show its picture" : "Show the page live"} onclick={() => onlive?.(!live)} data-proto-live><Icon name="globe" size="sm" /></button>
		{/if}
		<button type="button" class="p-ib sm" class:on={phone} aria-pressed={phone} aria-label="Phone size" title="Phone size" onclick={() => onphone?.(!phone)}><Icon name="smartphone" size="sm" /></button>
		<button type="button" class="p-ib sm" aria-label="Full screen" title="Full screen" onclick={fullscreen} data-proto-fullscreen><Icon name="maximize-2" size="sm" /></button>
	</div>
	{#if screens.length > 1}
		<div class="p-player-chapters">
			{#each screens as s (s.id)}
				<span class:on={s.id === screen?.id} style:--w={s.durationMs}>{s.name ?? s.src.split("/").at(-1)}</span>
			{/each}
		</div>
	{/if}
</div>

<style>
	.player {
		outline: none;
	}
	.player:focus-visible {
		box-shadow: 0 0 0 2px var(--accent);
	}
	.stage {
		display: grid;
		place-items: center;
		overflow: hidden;
		background: var(--media-bg);
	}
	.stage.phone .shot,
	.stage.phone .frame {
		width: 390px;
		max-width: 100%;
	}
	.shot {
		max-width: 100%;
		max-height: 100%;
		object-fit: contain;
	}
	.frame {
		width: 100%;
		height: 100%;
		border: 0;
		background: var(--white);
	}
	.empty {
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--media-text-3);
		padding: 16px;
		text-align: center;
	}
	.badges {
		position: absolute;
		top: 10px;
		left: 10px;
		z-index: 1;
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		pointer-events: none;
	}
	.player:fullscreen {
		display: flex;
		flex-direction: column;
	}
	.player:fullscreen .stage {
		flex: 1;
	}
	.pip {
		position: absolute;
		right: 12px;
		bottom: 12px;
		width: 28%;
		border-radius: var(--r-2);
		box-shadow: var(--shadow-2);
	}
	.caption {
		position: absolute;
		left: 50%;
		bottom: 14px;
		transform: translateX(-50%);
		max-width: 70%;
		padding: 4px 10px;
		border-radius: var(--r-2);
		background: color-mix(in srgb, var(--black) 70%, transparent);
		color: var(--white);
		font-size: var(--text-sm);
		text-align: center;
	}
	.scrub {
		cursor: pointer;
		touch-action: none;
	}
	.on {
		background: color-mix(in srgb, var(--white) 16%, transparent);
	}
</style>
