<script lang="ts">
	interface Props {
		value: string;
		checked: boolean;
		label: string;
		/** A line of muted text under the label. */
		sub?: string;
		disabled?: boolean;
		/** The radio group it belongs to; RadioGroup sets it. */
		name?: string;
		/** -1 off the group's one Tab stop (RadioGroup's roving focus); the browser's own grouping when left out. */
		tabindex?: number;
		/** The design system's state sheets: draw hover or focus without the pointer. */
		show?: "hover" | "focus";
		onchange?: (value: string) => void;
		onkeydown?: (event: KeyboardEvent) => void;
	}

	let { value, checked, label, sub, disabled = false, name, tabindex, show, onchange, onkeydown }: Props = $props();
</script>

<!-- Pane's `.p-radio`: a native radio, visually replaced by `.p-dot`. -->
<label class={["p-radio", sub && "p-choice", disabled && "is-disabled", show === "hover" && "is-hover", show === "focus" && "is-focus"]}>
	<input type="radio" {name} {value} {checked} {disabled} {tabindex} onchange={() => onchange?.(value)} {onkeydown} />
	<span class="p-dot"></span>
	{#if sub}
		<span><span>{label}</span><span class="p-sub">{sub}</span></span>
	{:else}
		<span>{label}</span>
	{/if}
</label>

<style>
	.p-radio > input:focus-visible {
		outline: none;
	}
	.p-choice {
		align-items: flex-start;
	}
	.p-choice > .p-dot {
		margin-top: 2px;
	}
</style>
