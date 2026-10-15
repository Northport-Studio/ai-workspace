<script lang="ts">
	/* The work composer's modes: Ask, Work, Prototype, Investigate, and Refine while a prototype round is open. */
	import Icon from "../../Icon.svelte";
	import { WORK_MODES, type WorkMode } from "./work.ts";

	interface Props {
		modes: WorkMode[];
		mode: WorkMode;
		onmode: (mode: WorkMode) => void;
		disabled?: boolean;
	}

	let { modes, mode, onmode, disabled = false }: Props = $props();
	const offered = $derived(WORK_MODES.filter((item) => modes.includes(item.value)));

	/** Arrow keys move between the modes, as in any radio group. */
	function key(event: KeyboardEvent) {
		const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
		if (!step) return;
		event.preventDefault();
		const at = offered.findIndex((item) => item.value === mode);
		const next = offered[(at + step + offered.length) % offered.length]!;
		onmode(next.value);
		(event.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-composer-mode="${next.value}"]`)?.focus();
	}
</script>

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div role="radiogroup" aria-label="What to start" tabindex="-1" class="flex max-w-full flex-none items-center gap-0.5 overflow-x-auto rounded-control border border-line bg-bg p-0.5" data-composer-modes onkeydown={key}>
	{#each offered as item (item.value)}
		{@const on = item.value === mode}
		<button
			type="button"
			role="radio"
			aria-checked={on}
			tabindex={on ? 0 : -1}
			{disabled}
			class={["inline-flex h-8 flex-none items-center gap-1.5 whitespace-nowrap rounded-control border-none px-2.5 text-small max-sm:h-10", on ? "bg-surface-active font-semibold text-fg" : "bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg"]}
			data-composer-mode={item.value}
			onclick={() => onmode(item.value)}
		>
			<Icon name={item.icon} size={14} class="flex-none" />{item.label}
		</button>
	{/each}
</div>
