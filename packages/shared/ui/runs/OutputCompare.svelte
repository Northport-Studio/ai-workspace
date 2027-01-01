<script lang="ts">
	// Compares two pictures of one screenshot set (W13, ported from the project page): a before with its after, or one
	// version with another, side by side or one over the other with a divider to drag. Any two can be picked; the set's
	// history shows under them as a strip, and a picture there takes the right side. Which two and how are this
	// dialog's own; it starts on the before and the latest after.
	import { untrack } from "svelte";
	import Button from "../Button.svelte";
	import Modal from "../Modal.svelte";
	import DialogBody from "../controls/DialogBody.svelte";
	import DialogFooter from "../controls/DialogFooter.svelte";
	import DialogHeader from "../controls/DialogHeader.svelte";
	import Segmented from "../controls/Segmented.svelte";
	import Select from "../controls/Select.svelte";
	import type { OutputShot } from "./OutputScreenshots.svelte";

	interface Props {
		title: string;
		/** Oldest first. */
		shots: OutputShot[];
		/** Where a picture's file opens (Files). */
		hrefOf?: (path: string) => string | null;
		onclose: () => void;
	}

	let { title, shots, hrefOf, onclose }: Props = $props();

	const first = untrack(() => {
		const b = shots.find((s) => s.side === "before") ?? shots[0];
		const a = shots.findLast((s) => s.side === "after" && s !== b) ?? shots.at(-1);
		return [b?.path ?? "", a?.path ?? ""] as const;
	});
	let left = $state(first[0]); // ui-state: the picture picked for the left
	let right = $state(first[1]); // ui-state: the picture picked for the right
	let mode = $state<"side" | "slider">("side"); // ui-state: the comparison picked
	let split = $state(50); // ui-state: where the slider's divider is, 0–100 from the left
	let frame = $state<HTMLDivElement>(); // ui-state: the slider's frame element

	const leftShot = $derived(shots.find((s) => s.path === left) ?? shots[0]!);
	const rightShot = $derived(shots.find((s) => s.path === right) ?? shots.at(-1)!);
	const options = $derived(shots.map((s) => ({ value: s.path, label: s.label })));
	const kind = $derived(shots.some((s) => s.side === "before") && shots.some((s) => s.side === "after") ? "Before and after" : `${shots.length} versions`);
	const openHref = $derived(hrefOf?.(rightShot.path) ?? null);

	function pick(shot: OutputShot) {
		if (shot.path === left) left = right;
		right = shot.path;
	}
	function drag(event: PointerEvent) {
		if (!frame || (event.type === "pointermove" && event.buttons !== 1)) return;
		const box = frame.getBoundingClientRect();
		split = Math.round(Math.min(100, Math.max(0, ((event.clientX - box.left) / box.width) * 100)));
	}
</script>

{#snippet caption(shot: OutputShot, side: string)}
	<span class="cap"><span class="p-c2">{side}</span><span class="ell">{shot.label}</span></span>
{/snippet}

<Modal width={1120} sheet label="Compare {title}" {onclose} data-screenshot-compare="">
	<DialogHeader {title} description={kind} />
	<DialogBody>
		<div class="bar">
			<Segmented
				size="sm"
				label="How to compare"
				items={[
					{ value: "side", label: "Side by side" },
					{ value: "slider", label: "Slider" },
				]}
				value={mode}
				onchange={(value) => (mode = value as "side" | "slider")}
			/>
			<div class="picks">
				<Select size="sm" label="Left" hideLabel value={left} {options} onchange={(value) => (left = value)} />
				<Button variant="ghost" size="sm" onclick={() => ([left, right] = [right, left])}>Swap</Button>
				<Select size="sm" label="Right" hideLabel value={right} {options} onchange={(value) => (right = value)} />
			</div>
		</div>
		{#if mode === "side"}
			<div class="side" data-compare-side>
				{#each [{ shot: leftShot, side: "Left" }, { shot: rightShot, side: "Right" }] as pane (pane.side)}
					<figure><img src={pane.shot.src} alt={pane.shot.label} /><figcaption>{@render caption(pane.shot, pane.side)}</figcaption></figure>
				{/each}
			</div>
		{:else}
			<div class="slider" data-compare-slider>
				<div class="caps">{@render caption(leftShot, "Left")}{@render caption(rightShot, "Right")}</div>
				<div bind:this={frame} class="frame" role="presentation" onpointerdown={drag} onpointermove={drag}>
					<img src={rightShot.src} alt={rightShot.label} draggable="false" />
					<img class="over" src={leftShot.src} alt={leftShot.label} draggable="false" style:clip-path="inset(0 {100 - split}% 0 0)" />
					<span class="divider" style:left="{split}%" aria-hidden="true"></span>
				</div>
				<input type="range" min="0" max="100" bind:value={split} aria-label="Divider between the pictures" />
			</div>
		{/if}
		{#if shots.length > 2}
			<section aria-label="History">
				<span class="p-c2 small">History</span>
				<ul class="strip">
					{#each shots as shot (shot.path)}
						{@const on = shot.path === right || shot.path === left}
						<li><button type="button" class="hist" class:on aria-pressed={on} title={shot.path} onclick={() => pick(shot)}><img src={shot.src} alt="" loading="lazy" /><span class="ell small">{shot.label}</span></button></li>
					{/each}
				</ul>
			</section>
		{/if}
	</DialogBody>
	<DialogFooter>
		{#if openHref}<a class="p-link open" href={openHref} onclick={onclose}>Open {rightShot.path.split("/").pop()} in Files</a>{/if}
		<Button variant="ghost" size="sm" onclick={onclose}>Close</Button>
	</DialogFooter>
</Modal>

<style>
	.bar {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
		align-items: end;
		margin-bottom: var(--s3);
	}
	.picks {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
		align-items: center;
		margin-left: auto;
	}
	.side {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--s3);
	}
	figure {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		min-width: 0;
		margin: 0;
	}
	img {
		display: block;
		width: 100%;
		border: 1px solid var(--line);
		border-radius: var(--r-2);
		background: var(--sunken);
	}
	figure img {
		max-height: 62vh;
		object-fit: contain;
		object-position: top;
	}
	.cap {
		display: flex;
		gap: var(--s2);
		align-items: baseline;
		min-width: 0;
		font-size: var(--text-sm);
	}
	.caps {
		display: flex;
		justify-content: space-between;
		gap: var(--s3);
	}
	.frame {
		position: relative;
		max-height: 62vh;
		overflow: auto;
		cursor: ew-resize;
		touch-action: none;
		user-select: none;
	}
	.frame .over {
		position: absolute;
		inset: 0;
		height: 100%;
		object-fit: cover;
		object-position: top;
	}
	.divider {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 2px;
		background: var(--accent-text);
		pointer-events: none;
	}
	.slider input {
		width: 100%;
	}
	.strip {
		display: flex;
		gap: var(--s2);
		margin: var(--s1) 0 0;
		padding: 0 0 var(--s1);
		overflow-x: auto;
		list-style: none;
	}
	.hist {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		width: 120px;
		padding: 0;
		border: none;
		background: none;
		text-align: left;
		cursor: pointer;
	}
	.hist img {
		aspect-ratio: 16 / 10;
		object-fit: cover;
		object-position: top;
	}
	.hist.on img {
		border-color: var(--accent-text);
	}
	.small {
		font-size: var(--text-sm);
	}
	.ell {
		overflow: hidden;
		min-width: 0;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.open {
		margin-right: auto;
		align-self: center;
	}
	@media (max-width: 640px) {
		.side {
			grid-template-columns: 1fr;
		}
	}
</style>
