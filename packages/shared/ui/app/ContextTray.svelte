<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One thing in the context box: its chip (a short label) and its row in the menu (the whole title). */
	export interface ContextTrayItem {
		/** `refKey` of the ref. */
		key: string;
		/** The chip: "#445", "ai-workspace", "Release notes". */
		label: string;
		/** The menu's row: "#445 Right-click context menu". */
		title: string;
		icon: IconName;
	}
</script>

<script lang="ts">
	/*
	 * The context box above New project: what was gathered from anywhere, to start a project with, attach, pin or drag
	 * out as one group. Drawn when it holds something, or while anything is dragged (then it takes the drop: the drag
	 * system reads `data-drop-target="context"`). Its header opens the menu; its grip drags every ref at once.
	 * Stateless: the refs live in the workspace's draft.
	 */
	import Icon from "../Icon.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuDivider from "../controls/MenuDivider.svelte";
	import MenuItem from "../controls/MenuItem.svelte";

	interface Props {
		items: ContextTrayItem[];
		/** Something is being dragged: the box is there to take it, even when empty, and lights up once the pointer is on it. */
		dragging?: boolean;
		/** Roomier rows (a phone's drawer). */
		roomy?: boolean;
		onremove: (key: string) => void;
		/** Start a project with it: the overview's composer. */
		onstart: () => void;
		/** Attach to a project or doc…: the host asks which. */
		onattach?: (anchor: HTMLElement) => void;
		onpinall?: () => void;
		onclear: () => void;
		/** The grip was dragged: the host puts the whole context on the drag. */
		ongroupdrag?: (event: DragEvent) => void;
	}

	let { items, dragging = false, roomy = false, onremove, onstart, onattach, onpinall, onclear, ongroupdrag }: Props = $props();

	let box = $state<HTMLElement>();
	let menuAt = $state<HTMLElement | null>(null);
	const count = $derived(items.length);
	const shown = $derived(count > 0);
	/** Enters minus leaves while a drag is on: only the target under the pointer lights up (R31), as the composer's does. */
	let depth = $state(0);
	const lit = $derived(dragging && depth > 0);
	$effect(() => {
		if (!dragging) depth = 0;
	});
	const enter = () => (depth += 1);
	const leave = () => (depth = Math.max(0, depth - 1));
	const dropped = () => (depth = 0);

	function close(then?: () => void) {
		menuAt = null;
		then?.();
	}
</script>

{#if count === 0 && dragging}
	<!-- Empty while a drag is on: laid over New project, so nothing under the pointer moves. It shows once the pointer is on it. -->
	<div class="relative mx-3 h-0 flex-none">
		<div
			class={[
				"absolute inset-x-0 top-0 z-20 flex h-10 items-center gap-1.5 rounded-(--r-2) border border-dashed px-3 text-(length:--text-sm)/(--lh)",
				lit ? "border-accent-text bg-accent-subtle text-accent-text" : "border-transparent bg-transparent text-transparent",
			]}
			role="region"
			aria-label="Your context"
			data-drop-target="context"
			data-context-box="0"
			data-dragging=""
			data-drop-lit={lit ? "" : undefined}
			ondragenter={enter}
			ondragleave={leave}
			ondrop={dropped}
		>
			<Icon name="plus" size={14} class="flex-none" /><span class="min-w-0 truncate" data-context-drop>Drop to add to your context</span>
		</div>
	</div>
{:else if shown}
	<div
		bind:this={box}
		class={[
			"mx-3 mb-2 flex flex-none flex-col gap-1.5 rounded-(--r-2) border px-2 pb-2 pt-1",
			lit ? "border-dashed border-accent-text bg-accent-subtle" : menuAt ? "border-accent" : "border-line-strong",
		]}
		role="region"
		aria-label="Your context"
		data-drop-target="context"
		data-context-box={count}
		data-dragging={dragging ? "" : undefined}
		data-drop-lit={lit ? "" : undefined}
		ondragenter={enter}
		ondragleave={leave}
		ondrop={dropped}
	>
		<div class="flex items-center gap-1">
			{#if ongroupdrag}
				<span
					class="grid h-6 w-4 flex-none cursor-grab place-items-center text-(--text-2)"
					draggable="true"
					role="button"
					tabindex="-1"
					aria-label="Drag the whole context"
					title="Drag the whole context"
					data-context-grip
					ondragstart={(event) => ongroupdrag(event)}
				><Icon name="grip-vertical" size={14} /></span>
			{/if}
			<button
				type="button"
				class={["flex min-w-0 flex-1 items-center gap-1.5 rounded-(--r-2) border-none bg-transparent px-1 text-left text-(length:--text-sm)/(--lh) font-semibold text-fg hover:bg-(--hover)", roomy ? "h-11" : "h-7"]}
				aria-haspopup="menu"
				aria-expanded={!!menuAt}
				data-context-head
				onclick={() => (menuAt = menuAt ? null : (box ?? null))}
			>
				<Icon name={lit ? "plus" : "paperclip"} size={14} class={lit ? "flex-none text-accent-text" : "flex-none"} />
				<!-- With a drag on it, the head says it takes it: the box keeps its size, so nothing under the pointer moves. -->
				{#if lit}<span class="min-w-0 flex-1 truncate text-accent-text" data-context-drop>Drop to add</span>{:else}<span class="min-w-0 flex-1 truncate">Context</span>{/if}
				<span class="flex flex-none items-center gap-0.5 font-normal text-(--text-2)" data-context-count>{count}<Icon name={menuAt ? "chevron-down" : "chevron-right"} size={14} /></span>
			</button>
		</div>
		<ul class="m-0 flex list-none flex-wrap gap-1 p-0" aria-label="In your context">
			{#each items as item (item.key)}
				<li class="inline-flex h-6 min-w-0 max-w-full items-center gap-1 rounded-(--r-2) bg-(--hover) px-1.5 text-(length:--text-sm)/(--lh) text-fg" title={item.title} data-context-chip={item.key}>
					<Icon name={item.icon} size={12} class="flex-none text-(--text-2)" /><span class="min-w-0 truncate">{item.label}</span>
				</li>
			{/each}
		</ul>
	</div>
{/if}

{#if menuAt}
	<Menu anchor={menuAt} placement="right-start" width={300} label="Your context" onclose={() => (menuAt = null)}>
		<p class="m-0 px-3 pb-1 pt-2 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)" data-context-menu-head>Your context · {count}</p>
		{#each items as item (item.key)}
			<div class="flex items-center gap-2 rounded-(--r-2) pl-3 pr-1 text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover)" data-context-row={item.key}>
				<Icon name={item.icon} size={16} class="flex-none text-(--text-2)" />
				<span class="min-w-0 flex-1 truncate py-2">{item.title}</span>
				<button type="button" role="menuitem" class="grid size-7 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) hover:bg-(--press) hover:text-fg" aria-label={`Remove ${item.title}`} data-context-remove={item.key} onclick={() => onremove(item.key)}>
					<Icon name="x" size={14} />
				</button>
			</div>
		{/each}
		<MenuDivider />
		<MenuItem onselect={() => close(onstart)}>
			{#snippet leading()}<Icon name="send" size={16} class="text-(--text-2)" />{/snippet}
			<span data-context-action="start">Start a project with it</span>
		</MenuItem>
		{#if onattach}
			<MenuItem onselect={() => { const at = box; close(); if (at) onattach(at); }}>
				{#snippet leading()}<Icon name="link" size={16} class="text-(--text-2)" />{/snippet}
				<span data-context-action="attach">Attach to a project or doc…</span>
			</MenuItem>
		{/if}
		{#if onpinall}
			<MenuItem onselect={() => close(onpinall)}>
				{#snippet leading()}<Icon name="pin" size={16} class="text-(--text-2)" />{/snippet}
				<span data-context-action="pin">Pin all</span>
			</MenuItem>
		{/if}
		<MenuDivider />
		<MenuItem onselect={() => close(onclear)}>
			{#snippet leading()}<Icon name="trash-2" size={16} class="text-(--text-2)" />{/snippet}
			<span data-context-action="clear">Clear</span>
		</MenuItem>
	</Menu>
{/if}
