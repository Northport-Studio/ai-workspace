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
	}

	let { mode, onchange, class: klass = "" }: Props = $props();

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
	class={cx("flex gap-[2px] rounded-panel border border-line bg-surface p-[3px]", klass)}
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
			class={cx(
				"flex items-center gap-[7px] rounded-control border-none px-[10px] py-[6px] text-small",
				mode === item.id ? "bg-surface-active text-fg" : "bg-transparent text-fg-muted hover:text-fg",
			)}
			onclick={() => onchange(item.id)}
		>
			<Icon name={item.icon} size={14} class="flex-none" />{item.label}<span class="font-mono text-small text-fg-muted">{item.key}</span>
		</button>
	{/each}
</div>
