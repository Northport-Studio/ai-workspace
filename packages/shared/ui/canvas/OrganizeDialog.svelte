<script lang="ts" module>
	/** A block's box in the preview, in canvas coordinates. `kind` picks its colour. */
	export interface OrganizePreviewRect {
		id: string;
		kind: "note" | "image" | "file" | "link" | "repo" | "group" | "other";
		x: number;
		y: number;
		w: number;
		h: number;
	}

	export interface OrganizeDistanceChoice {
		value: number;
		label: string;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Modal from "../Modal.svelte";
	import DialogBody from "../controls/DialogBody.svelte";
	import DialogFooter from "../controls/DialogFooter.svelte";
	import DialogHeader from "../controls/DialogHeader.svelte";
	import OptionCard from "../controls/OptionCard.svelte";
	import Segmented from "../controls/Segmented.svelte";

	interface Props {
		mode: "type" | "proximity";
		/** By proximity: how far apart blocks may be and still be one island. */
		distance: number;
		distances: OrganizeDistanceChoice[];
		/** What would happen: "12 blocks in 3 islands, 4 loose". */
		summary: string;
		/** Every block now, and where it would go. */
		before: OrganizePreviewRect[];
		after: OrganizePreviewRect[];
		/** How many blocks would move. Nothing to apply at 0. */
		moves: number;
		onmode: (mode: "type" | "proximity") => void;
		ondistance: (distance: number) => void;
		onapply: () => void;
		oncancel: () => void;
	}

	let { mode, distance, distances, summary, before, after, moves, onmode, ondistance, onapply, oncancel }: Props = $props();

	/** Colours by kind, from the avatar palette: the same kind reads the same in both pictures. */
	const FILL: Record<OrganizePreviewRect["kind"], string> = {
		note: "var(--color-avatar-5)",
		image: "var(--color-avatar-2)",
		file: "var(--color-avatar-6)",
		link: "var(--color-avatar-1)",
		repo: "var(--color-avatar-3)",
		group: "var(--color-avatar-4)",
		other: "var(--color-fg-6)",
	};
	const LEGEND: { kind: OrganizePreviewRect["kind"]; label: string }[] = [
		{ kind: "note", label: "Notes" },
		{ kind: "image", label: "Images" },
		{ kind: "file", label: "Files" },
		{ kind: "link", label: "Links" },
		{ kind: "repo", label: "Repos & code" },
		{ kind: "group", label: "Groups" },
		{ kind: "other", label: "Other" },
	];
	const present = $derived(LEGEND.filter((entry) => before.some((rect) => rect.kind === entry.kind)));

	/** The box both pictures are drawn in: they share a scale, so it is plain how far things move. */
	const frame = $derived.by(() => {
		const all = [...before, ...after];
		if (all.length === 0) return { x: 0, y: 0, w: 1, h: 1 };
		const x = Math.min(...all.map((r) => r.x));
		const y = Math.min(...all.map((r) => r.y));
		const w = Math.max(...all.map((r) => r.x + r.w)) - x;
		const h = Math.max(...all.map((r) => r.y + r.h)) - y;
		const pad = Math.max(w, h) * 0.04;
		return { x: x - pad, y: y - pad, w: w + pad * 2, h: h + pad * 2 };
	});
</script>

{#snippet picture(rects: OrganizePreviewRect[], caption: string, which: string)}
	<figure class="m-0 flex min-w-0 flex-1 flex-col gap-[6px]">
		<figcaption class="font-mono text-[10px] font-medium tracking-[.05em] text-fg-4">{caption}</figcaption>
		<svg
			viewBox="{frame.x} {frame.y} {frame.w} {frame.h}"
			preserveAspectRatio="xMidYMid meet"
			class="aspect-[4/3] w-full rounded-[9px] border border-line bg-bg"
			role="img"
			aria-label="{caption}: {rects.length} blocks"
			data-organize-preview={which}
		>
			{#each rects as rect (rect.id)}
				<rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} rx={Math.min(rect.w, rect.h) * 0.06} fill={FILL[rect.kind]} fill-opacity="0.75" />
			{/each}
		</svg>
	</figure>
{/snippet}

<Modal width={560} label="Organize the canvas" sheet onclose={() => oncancel()}>
	<div class="contents" data-dialog="organize">
		<DialogHeader title="Organize the canvas" description="Tidies the blocks on the canvas into grids. Blocks inside groups stay in their group. One Undo puts everything back." />
		<DialogBody class="gap-[14px] py-[10px]">
			<div class="grid grid-cols-1 gap-[8px] sm:grid-cols-2" role="radiogroup" aria-label="How to organize">
				<OptionCard title="By type" description="A grid per kind: notes, images, files, links, repos with their code, groups. From the top-left of the canvas." selected={mode === "type"} onselect={() => onmode("type")} />
				<OptionCard title="By proximity" description="Blocks batched together stay where they are as an island, each tidied by type. Loose blocks are collected together." selected={mode === "proximity"} onselect={() => onmode("proximity")} />
			</div>
			{#if mode === "proximity"}
				<div class="flex flex-wrap items-center justify-between gap-[8px]" data-organize-distance>
					<span class="text-[12.5px] text-fg-3">Blocks count as together when they are</span>
					<Segmented label="Island distance" items={distances.map((choice) => ({ value: String(choice.value), label: choice.label }))} value={String(distance)} onchange={(value) => ondistance(Number(value))} />
				</div>
			{/if}
			<div class="flex gap-[10px]">
				{@render picture(before, "NOW", "before")}
				{@render picture(after, "AFTER", "after")}
			</div>
			<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[4px]">
				{#each present as entry (entry.kind)}
					<span class="flex items-center gap-[5px] text-[11.5px] text-fg-4"><span class="h-[8px] w-[8px] rounded-[2px]" style="background:{FILL[entry.kind]}" aria-hidden="true"></span>{entry.label}</span>
				{/each}
			</div>
			<p class="m-0 text-[13px] text-fg-2" role="status" data-organize-summary>{summary}</p>
		</DialogBody>
		<DialogFooter>
			<Button variant="ghost" size="sm" onclick={() => oncancel()}>Cancel</Button>
			<Button variant="ink" size="sm" class="!px-[14px]" disabled={moves === 0} onclick={() => onapply()}>{moves === 0 ? "Already organized" : `Organize ${moves === 1 ? "1 block" : `${moves} blocks`}`}</Button>
		</DialogFooter>
	</div>
</Modal>
