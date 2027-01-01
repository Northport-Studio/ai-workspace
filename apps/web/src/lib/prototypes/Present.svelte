<!--
	Present mode (A46): a round full screen, for showing it to people and reviewing it. The screen at the playhead fills
	the stage with its pins on it; the bar plays, steps a screen and scrubs, with a marker per comment at its moment;
	the comments sit at the side (`side`). Pin mode turns a click on the screen into a pin and asks for its words.
	Keys: Space plays, ← → step, P pins, Esc leaves. Stateless: `PlayerState` and `ProtoReview` hold it all.
-->
<script lang="ts">
	import type { ProtoClip } from "@yard/shared/objects";
	import { Button, Icon, Spinner } from "@yard/shared/ui";
	import type { Snippet } from "svelte";
	import type { ClipMedia } from "./player.svelte.ts";
	import type { PendingPin, ProtoNote } from "./proto-review.svelte.ts";
	import { clock } from "./prototypes-list.svelte.ts";

	interface Props {
		title: string;
		round: number | null;
		screen: ProtoClip | null;
		media: Readonly<Record<string, ClipMedia>>;
		t: number;
		duration: number;
		paused: boolean;
		phone?: boolean;
		/** A marker on the scrub per comment, at its moment (percent). */
		markers: readonly { id: string; n: number; x: number; label: string }[];
		/** The pins on this screen. */
		pins: readonly ProtoNote[];
		focused?: string | null;
		pinning?: boolean;
		pending?: PendingPin | null;
		pinDraft?: string;
		pinBusy?: boolean;
		/** Drawn in its parent's box (the design system), not over the page. */
		inline?: boolean;
		side?: Snippet;
		ontoggle?: () => void;
		onseek?: (ms: number) => void;
		onnext?: () => void;
		onprev?: () => void;
		onexit?: () => void;
		onkey?: (e: KeyboardEvent) => void;
		onpinning?: (on: boolean) => void;
		onstage?: (x: number, y: number) => void;
		onpindraft?: (text: string) => void;
		onsavepin?: () => void;
		oncancelpin?: () => void;
		onnote?: (threadId: string) => void;
	}

	let {
		title,
		round,
		screen,
		media,
		t,
		duration,
		paused,
		phone = false,
		markers,
		pins,
		focused = null,
		pinning = false,
		pending = null,
		pinDraft = "",
		pinBusy = false,
		inline = false,
		side,
		ontoggle,
		onseek,
		onnext,
		onprev,
		onexit,
		onkey,
		onpinning,
		onstage,
		onpindraft,
		onsavepin,
		oncancelpin,
		onnote,
	}: Props = $props();

	const shown = $derived(screen ? media[screen.id] : undefined);
	const picture = $derived(phone && shown?.phone ? shown.phone : (shown?.url ?? null));
	const progress = $derived(duration > 0 ? Math.min(100, (t / duration) * 100) : 0);

	function scrub(e: PointerEvent) {
		const bar = e.currentTarget as HTMLElement;
		if (e.type === "pointerdown") bar.setPointerCapture(e.pointerId);
		else if (!bar.hasPointerCapture(e.pointerId)) return;
		const rect = bar.getBoundingClientRect();
		if (rect.width > 0) onseek?.(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) * duration);
	}

	function place(e: MouseEvent) {
		if (!pinning) return;
		const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
		if (box.width > 0 && box.height > 0) onstage?.((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
	}

	function focusIn(el: HTMLElement) {
		el.focus();
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="present" class:inline role="dialog" aria-modal={!inline} aria-label="Presenting {title}" tabindex="-1" onkeydown={onkey} use:focusIn data-proto-present>
	<header class="head">
		<Icon name="presentation" size="sm" />
		<b class="p-ell">{title}</b>
		{#if round}<span class="p-badge outline">Round {round}</span>{/if}
		<span class="grow"></span>
		<button type="button" class="p-tbtn" class:on={pinning} aria-pressed={pinning} title="Drop a pin on the screen (P)" onclick={() => onpinning?.(!pinning)} data-present-pin><Icon name="map-pin" size="sm" />{pinning ? "Click the screen" : "Pin"}</button>
		<button type="button" class="p-ib" aria-label="Leave present mode" title="Leave (Esc)" onclick={() => onexit?.()} data-present-exit><Icon name="x" size="sm" /></button>
	</header>
	<div class="body">
		<div class="stage" class:pinning>
			{#if !screen}
				<div class="empty">No screen at this point of the round.</div>
			{:else if shown?.error}
				<div class="empty"><Icon name="triangle-alert" /> {shown.error}</div>
			{:else if picture}
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
				<div class="shot" class:phone onclick={place}>
					<img src={picture} alt={screen.name ?? "Screen"} draggable="false" />
					{#each pins as pin (pin.thread.id)}
						<button type="button" class="p-pin" class:is-focus={focused === pin.thread.id} style:left="{pin.x! * 100}%" style:top="{pin.y! * 100}%" aria-label="Pin {pin.n}: {pin.text}" title={pin.text} onclick={(e) => (e.stopPropagation(), onnote?.(pin.thread.id))}>{pin.n}</button>
					{/each}
					{#if pending && pending.frameId === screen.id}
						<span class="p-pin pending" style:left="{pending.x * 100}%" style:top="{pending.y * 100}%" aria-hidden="true">+</span>
						<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
						<div class="p-composer pop" style:left="clamp(0px, calc({pending.x * 100}% - 130px), calc(100% - 260px))" style:top={pending.y <= 0.6 ? `calc(${pending.y * 100}% + 8px)` : undefined} style:bottom={pending.y > 0.6 ? `calc(${(1 - pending.y) * 100}% + 28px)` : undefined} onclick={(e) => e.stopPropagation()} data-present-pin-composer>
							<!-- svelte-ignore a11y_autofocus -->
							<textarea rows="2" autofocus placeholder="What about this, at {clock(pending.at * 1000)}?" aria-label="Pin comment" value={pinDraft} oninput={(e) => onpindraft?.(e.currentTarget.value)}></textarea>
							<div class="p-composer-bar">
								<button type="button" class="p-tbtn" onclick={() => oncancelpin?.()}>Cancel</button>
								<Button size="sm" variant="primary" disabled={!pinDraft.trim()} loading={pinBusy} onclick={() => onsavepin?.()}>Pin</Button>
							</div>
						</div>
					{/if}
				</div>
			{:else}
				<div class="empty"><Spinner size="sm" /></div>
			{/if}
		</div>
		{#if side}<aside class="side">{@render side()}</aside>{/if}
	</div>
	<div class="p-player-bar bar">
		<button type="button" class="p-ib sm" aria-label="Back a screen" title="Back a screen (←)" onclick={() => onprev?.()}><Icon name="chevron-left" size="sm" /></button>
		<button type="button" class="p-ib sm" aria-label={paused ? "Play" : "Pause"} title="{paused ? 'Play' : 'Pause'} (Space)" onclick={() => ontoggle?.()} data-present-play><Icon name={paused ? "play" : "pause"} size="sm" /></button>
		<button type="button" class="p-ib sm" aria-label="On a screen" title="On a screen (→)" onclick={() => onnext?.()}><Icon name="chevron-right" size="sm" /></button>
		<span>{clock(t)}</span>
		<div class="p-scrub scrub" style:--v="{progress}%" role="slider" tabindex="-1" aria-label="Playhead" aria-valuemin={0} aria-valuemax={duration} aria-valuenow={Math.round(t)} aria-valuetext={clock(t)} onpointerdown={scrub} onpointermove={scrub}>
			{#each markers as m (m.id)}
				<b style:--x="{m.x}%" title={m.label} data-present-marker={m.n}></b>
			{/each}
		</div>
		<span class="p-c3">{clock(duration)}</span>
	</div>
</div>

<style>
	.present {
		position: fixed;
		inset: 0;
		z-index: 60;
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto;
		background: var(--media-bg);
		color: var(--media-text, var(--white));
		outline: none;
	}
	.present.inline {
		position: relative;
		inset: auto;
		z-index: auto;
		height: 100%;
		min-height: 480px;
		border-radius: var(--r-3);
		overflow: hidden;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 12px;
		min-width: 0;
	}
	.head :global(.p-tbtn),
	.head :global(.p-ib),
	.head :global(.p-i) {
		color: inherit;
	}
	.grow {
		flex: 1;
	}
	.body {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		min-height: 0;
	}
	.stage {
		display: grid;
		place-items: center;
		min-height: 0;
		padding: 12px;
		overflow: hidden;
	}
	.stage.pinning .shot {
		cursor: crosshair;
	}
	.shot {
		position: relative;
		max-width: 100%;
		max-height: 100%;
		line-height: 0;
	}
	.shot img {
		max-width: 100%;
		max-height: calc(100vh - 140px);
		object-fit: contain;
		user-select: none;
	}
	.present.inline .shot img {
		max-height: 380px;
	}
	.shot.phone img {
		width: 390px;
		max-width: 100%;
	}
	.shot :global(.p-pin) {
		margin: -22px 0 0 -11px;
		cursor: pointer;
		border: 0;
		line-height: 1;
	}
	.shot :global(.p-pin.is-focus) {
		outline: 2px solid var(--white);
		outline-offset: 2px;
	}
	.pending {
		opacity: 0.85;
	}
	.pop {
		position: absolute;
		width: min(260px, 100%);
		margin: 0;
		line-height: 1.45;
		color: var(--text);
		box-shadow: var(--shadow-3), inset 0 0 0 1px var(--line-strong);
	}
	.side {
		width: 340px;
		min-height: 0;
		display: flex;
		flex-direction: column;
		background: var(--bg);
		color: var(--text);
		border-left: 1px solid var(--line);
	}
	.empty {
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--media-text-3);
	}
	.bar {
		padding: 8px 12px;
	}
	.scrub {
		cursor: pointer;
		touch-action: none;
	}
	.on {
		background: color-mix(in srgb, var(--white) 16%, transparent);
	}
	@media (max-width: 760px) {
		.body {
			grid-template-columns: minmax(0, 1fr);
		}
		.side {
			display: none;
		}
	}
</style>
