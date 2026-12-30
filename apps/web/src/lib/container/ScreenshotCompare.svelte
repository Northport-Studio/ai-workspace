<script lang="ts">
	/*
	 * Compares two pictures of one screenshot set (`screenshotSets`): a before with its after, or one version with
	 * another. Side by side, or one over the other with a divider to drag. Any two pictures of the set can be picked,
	 * and the set's history shows under them as a strip: a picture there takes the right side.
	 */
	import { untrack } from "svelte";
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal, Segmented, Select } from "@yard/shared/ui";
	import { comparePair, setShots, type ScreenshotSet, type Shot } from "./project-screenshots.ts";

	interface Props {
		set: ScreenshotSet;
		srcOf: (path: string) => string;
		hrefOf: (path: string) => string;
		onclose: () => void;
	}

	let { set, srcOf, hrefOf, onclose }: Props = $props();

	const shots = $derived(setShots(set));
	// The pair it opens on; the set does not change while it is open.
	const first = untrack(() => comparePair(set));
	let left = $state(first?.[0].path ?? ""); // ui-state: the picture picked for the left
	let right = $state(first?.[1].path ?? ""); // ui-state: the picture picked for the right
	let mode = $state<"side" | "slider">("side"); // ui-state: the comparison mode picked
	/** Where the divider is in the slider, 0–100 from the left: the left picture shows up to it. */
	let split = $state(50); // ui-state: the slider's drag position

	const leftShot = $derived(shots.find((shot) => shot.path === left) ?? shots[0]!);
	const rightShot = $derived(shots.find((shot) => shot.path === right) ?? shots[0]!);
	const options = $derived(shots.map((shot) => ({ value: shot.path, label: shot.label })));
	const kind = $derived(set.before.length && set.after.length ? "Before and after" : `${shots.length} versions`);

	/** A picture of the history takes the right side; the one there moves left when it was already on the left. */
	function pick(shot: Shot) {
		if (shot.path === left) left = right;
		right = shot.path;
	}
	function swap() {
		[left, right] = [right, left];
	}
	let frame = $state<HTMLDivElement>(); // ui-state: the frame's element
	function drag(event: PointerEvent) {
		if (!frame || (event.type === "pointermove" && event.buttons !== 1)) return;
		const box = frame.getBoundingClientRect();
		split = Math.round(Math.min(100, Math.max(0, ((event.clientX - box.left) / box.width) * 100)));
	}
</script>

{#snippet caption(shot: Shot, side: string)}
	<span class="flex min-w-0 items-baseline gap-2 text-(length:--text-sm)/(--lh)"><span class="text-(--text-2)">{side}</span><span class="truncate text-fg">{shot.label}</span></span>
{/snippet}

<Modal width={1120} sheet label="Compare {set.title}" {onclose} data-screenshot-compare={set.key}>
	<DialogHeader title={set.title} description={kind} />
	<DialogBody class="gap-3 py-3">
		<div class="flex flex-wrap items-end gap-2">
			<Segmented
				size="sm"
				label="How to compare"
				items={[
					{ value: "side", label: "Side by side" },
					{ value: "slider", label: "Slider" },
				]}
				value={mode}
				onchange={(value) => (mode = value as "side" | "slider")}
				data-compare-mode
			/>
			<div class="ml-auto flex min-w-0 flex-wrap items-center gap-2">
				<Select size="sm" label="Left" hideLabel value={left} {options} onchange={(value) => (left = value)} />
				<Button variant="ghost" size="sm" onclick={swap} data-compare-swap>Swap</Button>
				<Select size="sm" label="Right" hideLabel value={right} {options} onchange={(value) => (right = value)} />
			</div>
		</div>

		{#if mode === "side"}
			<div class="grid grid-cols-2 gap-3 max-sm:grid-cols-1" data-compare-side>
				{#each [{ shot: leftShot, side: "Left" }, { shot: rightShot, side: "Right" }] as pane (pane.side)}
					<figure class="m-0 flex min-w-0 flex-col gap-1">
						<img src={srcOf(pane.shot.path)} alt={pane.shot.label} class="max-h-[62vh] w-full rounded-(--r-2) border border-line bg-bg-subtle object-contain object-top" />
						<figcaption>{@render caption(pane.shot, pane.side)}</figcaption>
					</figure>
				{/each}
			</div>
		{:else}
			<div class="flex flex-col gap-1" data-compare-slider>
				<div class="flex justify-between gap-3">{@render caption(leftShot, "Left")}{@render caption(rightShot, "Right")}</div>
				<div
					bind:this={frame}
					class="relative max-h-[62vh] cursor-ew-resize touch-none select-none overflow-auto rounded-(--r-2) border border-line bg-bg-subtle"
					role="presentation"
					onpointerdown={drag}
					onpointermove={drag}
				>
					<img src={srcOf(rightShot.path)} alt={rightShot.label} draggable="false" class="block w-full" />
					<img src={srcOf(leftShot.path)} alt={leftShot.label} draggable="false" class="absolute inset-0 block h-full w-full object-cover object-top" style:clip-path="inset(0 {100 - split}% 0 0)" />
					<span class="pointer-events-none absolute inset-y-0 w-0.5 bg-accent-text" style:left="{split}%" aria-hidden="true"></span>
				</div>
				<input type="range" min="0" max="100" bind:value={split} aria-label="Divider between the pictures" class="w-full accent-current text-accent-text" />
			</div>
		{/if}

		{#if shots.length > 2}
			<section class="flex min-w-0 flex-col gap-1" aria-label="History">
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">History · newest first</span>
				<ul class="m-0 flex list-none gap-2 overflow-x-auto p-0 pb-1" data-compare-history>
					{#each shots as shot (shot.path)}
						<li class="w-[120px] shrink-0">
							<button type="button" class="flex w-full flex-col gap-1 border-none bg-transparent p-0 text-left" aria-pressed={shot.path === right || shot.path === left} title={shot.path} onclick={() => pick(shot)}>
								<img src={srcOf(shot.path)} alt="" loading="lazy" class="aspect-[16/10] w-full rounded-(--r-2) border object-cover object-top {shot.path === right || shot.path === left ? 'border-accent-text' : 'border-line hover:border-line-strong'}" />
								<span class="truncate text-(length:--text-sm)/(--lh) {shot.path === right ? 'text-fg' : 'text-(--text-2)'}">{shot.label}</span>
							</button>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	</DialogBody>
	<DialogFooter>
		<a class="mr-auto self-center text-(length:--text-sm)/(--lh) text-accent-text underline underline-offset-2 hover:text-fg" href={hrefOf(rightShot.path)} onclick={onclose}>Open {rightShot.path.split("/").pop()} in Files</a>
		<Button variant="ghost" size="sm" onclick={onclose}>Close</Button>
	</DialogFooter>
</Modal>
