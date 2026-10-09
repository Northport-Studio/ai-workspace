<script lang="ts">
	import type { Block, BlockOf } from "@yard/shared/canvas";
	import { Button, cx, Status, Tag } from "@yard/shared/ui";
	import RichEditor from "#lib/editor/RichEditor.svelte";
	import CanvasBlock from "./CanvasBlock.svelte";
	import { displayUrl, type CanvasState } from "./canvas.svelte.ts";
	import type { GroupView } from "./group-view.svelte.ts";
	import { noteDnd, noteFiles } from "./note-dnd.ts";

	interface Props {
		canvas: CanvasState;
		group: BlockOf<"context">;
		view: GroupView;
		/** The canvas's pannable area, to tell where on the canvas a block leaves the window. */
		surface: () => HTMLElement | null;
	}

	let { canvas, group, view, surface }: Props = $props();

	let area = $state<HTMLElement>();
	const children = $derived(canvas.childrenOf(group.id));
	const layout = $derived(canvas.groupLayout(group.id));
	const picked = $derived(children.find((child) => child.id === canvas.expandedChildId) ?? null);
	// Block objects are replaced on every document change; the text they point at is not.
	const pickedNote = $derived(picked?.type === "note" ? picked.id : null);
	const pickedFragment = $derived(pickedNote ? canvas.noteFragment(pickedNote) : null);
	const dropActive = $derived(canvas.dropTargetId === group.id);
	// `In N projects` for the picked block too: the window shows it as the canvas does.
	const pickedBadge = $derived(picked ? canvas.badgeFor(picked) : undefined);

	const KIND: Partial<Record<Block["type"], string>> = { note: "Note", image: "Image", link: "Link", file: "File", context: "Group", repo: "Repository", code: "File" };
	const kindOf = (type: Block["type"]): string => KIND[type] ?? type.charAt(0).toUpperCase() + type.slice(1);
	const STATUS_TONE = { amber: "warn", red: "danger", green: "ok" } as const;
	const preview = (child: Block) => {
		if (child.type === "context") {
			const inside = canvas.childrenOf(child.id).length;
			return `${inside} ${inside === 1 ? "block" : "blocks"} inside`;
		}
		return child.type === "note" ? canvas.notePreview(child.id).text : child.type === "link" ? displayUrl(child.url) : child.type === "code" ? child.path : "";
	};

	$effect(() => {
		if (area) view.show(group.id, area, surface);
	});
	$effect(() => view.settle(layout));
	// While the window is open, blocks dragged over it on the canvas go into this group.
	$effect(() => {
		const entry = { id: group.id, hit: view.hit };
		canvas.groupDrop = entry;
		return () => {
			if (canvas.groupDrop === entry) canvas.groupDrop = null;
		};
	});
	$effect(() => {
		const node = area;
		if (!node) return;
		// Not passive: the wheel pans this canvas, not the page or the canvas behind the window.
		node.addEventListener("wheel", view.wheel, { passive: false });
		return () => node.removeEventListener("wheel", view.wheel);
	});
	$effect(() => () => view.dispose());
</script>

<div class="flex min-h-0 flex-1 flex-col sm:flex-row" data-group-window={group.id}>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		bind:this={area}
		bind:clientWidth={view.size.w}
		bind:clientHeight={view.size.h}
		class={cx("canvas-dots relative min-h-[200px] min-w-0 flex-1 touch-none select-none overflow-hidden bg-bg outline-offset-[-2px]", dropActive && "outline-2 outline-focus outline-dashed")}
		style="background-position:{view.viewport.x}px {view.viewport.y}px;background-size:{20 * view.viewport.zoom}px {20 * view.viewport.zoom}px"
		data-group-canvas={group.id}
		data-drop-active={dropActive ? "" : undefined}
		onpointerdown={view.down}
	>
		<div class="absolute left-0 top-0 h-px w-px origin-top-left" style="transform:translate({view.viewport.x}px,{view.viewport.y}px) scale({view.viewport.zoom})">
			{#each children as child (child.id)}
				{@const base = layout.get(child.id)}
				{#if base}
					<CanvasBlock {canvas} block={child} nested={{ rect: view.rectOf(child.id, base), picked: canvas.expandedChildId === child.id, dragging: view.drag?.id === child.id }} />
				{/if}
			{/each}
		</div>
		{#if children.length === 0}
			<span class="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center text-body text-fg-muted">Nothing in this group yet. Drag blocks here from the board.</span>
		{/if}
		<span class={cx("pointer-events-none absolute bottom-2.5 left-3 right-3 truncate text-small", dropActive ? "text-fg" : "text-fg-muted")}>
			{dropActive ? `Release to move it into ${group.title}` : canvas.readOnly ? "Read-only while the runner is offline" : "Drag blocks in from the board, or drag one out of the window to take it out"}
		</span>
	</div>

	{#if picked}
		<!-- The picked block, larger: a note to write in, a picture, what a group inside holds. -->
		<div class="flex max-h-[45%] min-h-0 flex-none flex-col border-t border-line bg-surface sm:max-h-none sm:w-[340px] sm:border-l sm:border-t-0" data-group-picked={picked.id}>
			<div class="flex flex-none items-center gap-2.5 border-b border-line px-3 py-2.5">
				<Tag>{kindOf(picked.type)}</Tag>
				{#if pickedBadge}{@const tone = canvas.badgeTone(picked)}<span class="flex flex-none" title={canvas.badgeTitle(picked)} data-picked-badge>{#if tone === "accent"}<Tag>{pickedBadge}</Tag>{:else}<Status label={pickedBadge} tone={STATUS_TONE[tone]} />{/if}</span>{/if}
				<span class="flex min-w-0 flex-1 flex-col gap-0.5">
					<span class="truncate text-body font-semibold">{canvas.titleOf(picked)}</span>
					{#if preview(picked)}<span class="truncate text-small text-fg-muted">{preview(picked)}</span>{/if}
				</span>
				{#if !canvas.readOnly}
					<Button variant="secondary" size="sm" onclick={() => canvas.moveOut(picked.id)}>Move out to canvas</Button>
				{/if}
			</div>
			<div class="min-h-0 flex-1 overflow-auto">
				{#if picked.type === "note" && pickedFragment}
					<div class="paper min-h-full bg-surface py-[14px] pl-[26px] pr-4 text-fg">
						<RichEditor
							label="Note"
							fragment={pickedFragment}
							provider={canvas.provider}
							user={canvas.user}
							editable={!canvas.readOnly}
							files={noteFiles(canvas)}
							dnd={noteDnd(canvas)}
							placeholder={canvas.readOnly ? undefined : "Write something…"}
						/>
					</div>
				{:else if picked.type === "image" && picked.file}
					<img src={canvas.host.fileUrl(picked.file)} alt={picked.title} class="max-h-[360px] w-full object-contain" />
				{:else if picked.type === "context"}
					<!-- A group inside the group: what it holds, one line each. Opening it goes one level in. -->
					<div class="flex flex-col gap-1 px-3 py-2.5" data-nested-group={picked.id}>
						{#each canvas.childrenOf(picked.id) as inner (inner.id)}
							<span class="flex min-w-0 items-center gap-2 text-body text-fg">
								<Tag>{kindOf(inner.type)}</Tag>
								<span class="min-w-0 flex-1 truncate">{canvas.titleOf(inner)}</span>
							</span>
						{:else}
							<span class="text-small text-fg-muted">Nothing in this group yet.</span>
						{/each}
						<div class="mt-1"><Button variant="secondary" size="sm" onclick={() => canvas.expand(picked.id)}>Open this group</Button></div>
					</div>
				{:else}
					<div class="px-3 py-2.5"><Button variant="secondary" size="sm" onclick={() => canvas.expand(picked.id)}>Open</Button></div>
				{/if}
			</div>
		</div>
	{/if}
</div>
