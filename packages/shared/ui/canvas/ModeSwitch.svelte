<script lang="ts" module>
	export type CanvasMode = "select" | "hand";

	const MODES: { id: CanvasMode; label: string; key: string }[] = [
		{ id: "select", label: "Select", key: "V" },
		{ id: "hand", label: "Hand", key: "H" },
	];
</script>

<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		mode: CanvasMode;
		onchange: (mode: CanvasMode) => void;
		/** Positioning classes from the canvas (the design puts it top-right). */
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
	class={cx("flex gap-[2px] rounded-[10px] border border-line-soft bg-surface-3 p-[3px] leading-[normal]", klass)}
	onkeydown={keydown}
>
	{#each MODES as item (item.id)}
		<button
			type="button"
			role="radio"
			aria-checked={mode === item.id}
			tabindex={mode === item.id ? 0 : -1}
			data-mode={item.id}
			class={cx(
				"flex items-center gap-[7px] rounded-[7px] border-none px-[10px] py-[6px] text-[12px]",
				mode === item.id ? "bg-hover-3 text-fg" : "bg-transparent text-fg-3 hover:text-fg",
			)}
			onclick={() => onchange(item.id)}
		>
			{item.label}<span class="font-mono text-[10px] text-fg-6">{item.key}</span>
		</button>
	{/each}
</div>
