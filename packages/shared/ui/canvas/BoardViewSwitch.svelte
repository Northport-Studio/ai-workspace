<script lang="ts" module>
	/** How a tab's blocks are shown: placed on the canvas, or as a list in sections. */
	export type BoardView = "canvas" | "list";

	const VIEWS: { id: BoardView; label: string; icon: "board" | "list" }[] = [
		{ id: "canvas", label: "Canvas", icon: "board" },
		{ id: "list", label: "List", icon: "list" },
	];
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";

	interface Props {
		view: BoardView;
		onchange: (view: BoardView) => void;
		/** Icons only (a narrow bar; 44px on a phone): the names are the buttons' labels. */
		compact?: boolean;
	}

	let { view, onchange, compact = false }: Props = $props();

	let group = $state<HTMLDivElement>();

	function keydown(event: KeyboardEvent) {
		if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
		event.preventDefault();
		event.stopPropagation();
		const next = view === "canvas" ? "list" : "canvas";
		onchange(next);
		group?.querySelector<HTMLButtonElement>(`[data-board-view="${next}"]`)?.focus();
	}
</script>

<!-- First in a tab's bar: the same blocks, on the canvas or as a list. -->
<div bind:this={group} role="radiogroup" aria-label="How the tab is shown" tabindex="-1" class="flex flex-none gap-0.5 rounded-panel border border-line bg-surface p-0.5 max-sm:border-none max-sm:bg-transparent max-sm:p-0" data-board-view-switch onkeydown={keydown}>
	{#each VIEWS as item (item.id)}
		<button
			type="button"
			role="radio"
			aria-checked={view === item.id}
			aria-label={compact ? item.label : undefined}
			title={compact ? item.label : undefined}
			tabindex={view === item.id ? 0 : -1}
			data-board-view={item.id}
			class={["flex items-center gap-1.5 rounded-control border-none text-small font-medium transition-colors duration-150", compact ? "size-8 justify-center max-sm:size-11" : "h-8 px-2.5", view === item.id ? "bg-surface-active text-fg" : "bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg"]}
			onclick={() => onchange(item.id)}
		>
			<Icon name={item.icon} size={16} class="flex-none" />{#if !compact}{item.label}{/if}
		</button>
	{/each}
</div>
