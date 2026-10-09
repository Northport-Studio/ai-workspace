<script lang="ts" module>
	export type CanvasMode = "select" | "hand";

	const MODES: { id: CanvasMode; label: string; key: string; icon: "pointer" | "hand" }[] = [
		{ id: "select", label: "Select", key: "V", icon: "pointer" },
		{ id: "hand", label: "Hand", key: "H", icon: "hand" },
	];
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		mode: CanvasMode;
		onchange: (mode: CanvasMode) => void;
		/** Positioning classes from the canvas (it sits top-left). */
		class?: string;
		/** Icons only, 44px (a phone): the names are the buttons' labels. */
		compact?: boolean;
	}

	let { mode, onchange, class: klass = "", compact = false }: Props = $props();

	let group = $state<HTMLDivElement>();

	function keydown(event: KeyboardEvent) {
		if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
		event.preventDefault();
		const next = mode === "select" ? "hand" : "select";
		onchange(next);
		group?.querySelector<HTMLButtonElement>(`[data-mode="${next}"]`)?.focus();
	}
</script>

<div
	bind:this={group}
	role="radiogroup"
	aria-label="Cursor mode"
	tabindex="-1"
	class={cx("flex gap-0.5 rounded-panel border border-line bg-surface p-1", klass)}
	onkeydown={keydown}
>
	{#each MODES as item (item.id)}
		<button
			type="button"
			role="radio"
			aria-checked={mode === item.id}
			tabindex={mode === item.id ? 0 : -1}
			data-mode={item.id}
			title="{item.label} ({item.key})"
			aria-label={compact ? item.label : undefined}
			class={cx(
				"flex items-center gap-1.5 rounded-control border-none text-small font-medium transition-colors duration-150",
				compact ? "size-11 justify-center" : "h-8 px-2.5",
				mode === item.id ? "bg-surface-active text-fg" : "bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg",
			)}
			onclick={() => onchange(item.id)}
		>
			<Icon name={item.icon} size={compact ? 20 : 16} class="flex-none" />{#if !compact}{item.label}<kbd class="font-sans text-small font-normal text-fg-muted">{item.key}</kbd>{/if}
		</button>
	{/each}
</div>
