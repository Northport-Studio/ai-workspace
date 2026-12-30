<script lang="ts">
	/*
	 * The crop tool (A41, §2.5): the photo in its frame (after the quarter turns), straightened and scaled so no corner
	 * shows, with the crop drawn over it (drag its inside to move it, a corner to size it). Under it: the aspect presets
	 * (Free, 16:9, 4:5, 1:1, Original), Rotate 90°, the Straighten slider, Reset, and Save as copy (the default) or
	 * Replace original (asked first; the original is kept). Stateless: the lightbox state holds the crop; only the
	 * drag in progress is kept here.
	 */
	import { Button, ConfirmDialog, Segmented, Slider } from "@yard/shared/ui";
	import { ASPECTS, type AspectId, type CropHandle, type CropRect, type QuarterTurn, straightenScale } from "./crop.ts";

	interface Props {
		src: string | null;
		/** The photo's own size, before any turn. */
		width: number;
		height: number;
		crop: CropRect;
		rotate: QuarterTurn;
		straighten: number;
		aspect: AspectId;
		/** Something would change: Save is on. */
		changed: boolean;
		saving?: boolean;
		confirmReplace?: boolean;
		name: string;
		onaspect: (id: AspectId) => void;
		onturn: () => void;
		onstraighten: (deg: number) => void;
		ondrag: (from: CropRect, handle: CropHandle, dx: number, dy: number) => void;
		onreset: () => void;
		onsave: (saveAs: "copy" | "replace") => void;
		oncancelreplace: () => void;
		oncancel: () => void;
	}

	let { src, width, height, crop, rotate, straighten, aspect, changed, saving = false, confirmReplace = false, name, onaspect, onturn, onstraighten, ondrag, onreset, onsave, oncancelreplace, oncancel }: Props = $props();

	// ui-state: the drag in progress (which handle, where it started, the crop then, the frame's size on screen).
	let drag = $state<{ handle: CropHandle; x: number; y: number; from: CropRect; w: number; h: number } | null>(null);

	const turned = $derived(rotate === 90 || rotate === 270);
	const fw = $derived(turned ? height : width);
	const fh = $derived(turned ? width : height);
	const scale = $derived(1 / straightenScale(fw, fh, straighten));
	// The picture before it is turned, as a share of the frame: a quarter turn swaps which side fills which.
	const imgStyle = $derived(`width: ${((turned ? fh / fw : 1) * 100).toFixed(3)}%; height: ${((turned ? fw / fh : 1) * 100).toFixed(3)}%; transform: translate(-50%, -50%) rotate(${rotate + straighten}deg) scale(${scale.toFixed(4)})`);
	const rectStyle = $derived(`left: ${crop.x * 100}%; top: ${crop.y * 100}%; width: ${crop.w * 100}%; height: ${crop.h * 100}%`);
	const items = ASPECTS.map((a) => ({ value: a.id, label: a.label }));

	function down(e: PointerEvent, handle: CropHandle) {
		const frame = (e.currentTarget as HTMLElement).closest("[data-crop-frame]")?.getBoundingClientRect();
		if (!frame) return;
		e.preventDefault();
		e.stopPropagation();
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		drag = { handle, x: e.clientX, y: e.clientY, from: crop, w: frame.width, h: frame.height };
	}
	function move(e: PointerEvent) {
		if (!drag) return;
		ondrag(drag.from, drag.handle, (e.clientX - drag.x) / drag.w, (e.clientY - drag.y) / drag.h);
	}
	const up = () => (drag = null);
</script>

<div class="crop" data-crop-tool>
	<div class="stage">
		<div class="frame" style={`aspect-ratio: ${fw} / ${fh}`} data-crop-frame>
			{#if src}<img {src} alt={name} style={imgStyle} draggable="false" />{/if}
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class="rect" style={rectStyle} onpointerdown={(e) => down(e, "move")} onpointermove={move} onpointerup={up} onpointercancel={up} data-crop-rect>
				<span class="grid" aria-hidden="true"></span>
				{#each ["nw", "ne", "sw", "se"] as const as h (h)}
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<span class={`handle ${h}`} onpointerdown={(e) => down(e, h)} onpointermove={move} onpointerup={up} onpointercancel={up} data-crop-handle={h}></span>
				{/each}
			</div>
		</div>
	</div>
	<div class="tools" role="toolbar" aria-label="Crop and rotate">
		<Segmented {items} value={aspect} onchange={(v) => onaspect(v as AspectId)} size="sm" role="radio" label="Aspect" data-crop-aspect />
		<Button variant="ghost" size="sm" icon="rotate-cw" onclick={onturn} data-crop-rotate>Rotate 90°</Button>
		<div class="straighten">
			<Slider value={straighten} min={-45} max={45} step={0.5} label="Straighten" format={(v) => `${v > 0 ? "+" : ""}${v}°`} onchange={onstraighten} />
		</div>
		<Button variant="ghost" size="sm" icon="undo-2" onclick={onreset} disabled={!changed} data-crop-reset>Reset</Button>
		<span class="grow"></span>
		<Button variant="ghost" size="sm" onclick={oncancel}>Cancel</Button>
		<Button variant="secondary" size="sm" onclick={() => onsave("replace")} disabled={!changed || saving} data-crop-replace>Replace original</Button>
		<Button variant="primary" size="sm" onclick={() => onsave("copy")} disabled={!changed} loading={saving} data-crop-save>Save as copy</Button>
	</div>
</div>

{#if confirmReplace}
	<ConfirmDialog
		title="Replace the original?"
		body={`${name} will be rewritten with the crop. The original is kept in .yard/photos/originals, so it can be brought back.`}
		confirmLabel="Replace original"
		tone="danger"
		busy={saving}
		onconfirm={() => onsave("replace")}
		oncancel={oncancelreplace}
		data-dialog="photo-replace"
	/>
{/if}

<style>
	.crop {
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto;
		min-height: 0;
		height: 100%;
	}
	.stage {
		display: grid;
		place-items: center;
		padding: 16px 48px;
		min-height: 0;
	}
	.frame {
		position: relative;
		max-width: 100%;
		max-height: 100%;
		height: 100%;
		overflow: hidden;
		background: var(--media-bg);
	}
	.frame img {
		position: absolute;
		left: 50%;
		top: 50%;
		object-fit: fill;
		user-select: none;
		pointer-events: none;
	}
	.rect {
		position: absolute;
		cursor: move;
		touch-action: none;
		box-shadow:
			0 0 0 1px var(--white),
			0 0 0 9999px color-mix(in srgb, var(--black) 55%, transparent);
	}
	.grid {
		position: absolute;
		inset: 0;
		pointer-events: none;
		background:
			linear-gradient(to right, transparent calc(33.33% - 0.5px), color-mix(in srgb, var(--white) 40%, transparent) 0 calc(33.33% + 0.5px), transparent 0 calc(66.66% - 0.5px), color-mix(in srgb, var(--white) 40%, transparent) 0 calc(66.66% + 0.5px), transparent 0), /* tokens-allow: the rule-of-thirds lines, not a surface */
			linear-gradient(to bottom, transparent calc(33.33% - 0.5px), color-mix(in srgb, var(--white) 40%, transparent) 0 calc(33.33% + 0.5px), transparent 0 calc(66.66% - 0.5px), color-mix(in srgb, var(--white) 40%, transparent) 0 calc(66.66% + 0.5px), transparent 0); /* tokens-allow: the rule-of-thirds lines, not a surface */
	}
	.handle {
		position: absolute;
		width: 14px;
		height: 14px;
		border: 3px solid var(--white);
		touch-action: none;
	}
	.handle.nw {
		left: -3px;
		top: -3px;
		border-right: 0;
		border-bottom: 0;
		cursor: nwse-resize;
	}
	.handle.ne {
		right: -3px;
		top: -3px;
		border-left: 0;
		border-bottom: 0;
		cursor: nesw-resize;
	}
	.handle.sw {
		left: -3px;
		bottom: -3px;
		border-right: 0;
		border-top: 0;
		cursor: nesw-resize;
	}
	.handle.se {
		right: -3px;
		bottom: -3px;
		border-left: 0;
		border-top: 0;
		cursor: nwse-resize;
	}
	.tools {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px;
		padding: 10px 14px 14px;
		background: var(--panel);
		color: var(--text);
		border-top: 1px solid var(--line);
	}
	.straighten {
		width: 180px;
	}
	.grow {
		flex: 1;
	}
</style>
