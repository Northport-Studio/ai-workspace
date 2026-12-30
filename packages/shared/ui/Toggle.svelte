<script lang="ts">
	interface Props {
		checked: boolean;
		/** Accessible name; callers render the visible label next to the switch. */
		label: string;
		disabled?: boolean;
		/** The design system's state sheets: draw hover or focus without the pointer. */
		show?: "hover" | "focus";
		onchange?: (checked: boolean) => void;
	}

	let { checked, label, disabled = false, show, onchange }: Props = $props();
</script>

<!-- Pane's `.p-switch` on a button (`role="switch"`): the track is drawn inside it, so where a phone's sheet makes
     every control at least 44px the button grows around it and the switch keeps its shape. Exported as `Switch` too. -->
<button
	type="button"
	role="switch"
	aria-checked={checked}
	aria-label={label}
	{disabled}
	onclick={() => onchange?.(!checked)}
	class={["p-switch", disabled && "is-disabled", show === "hover" && "is-hover", show === "focus" && "is-focus"]}
>
	<span class="p-track"></span>
</button>

<style>
	.p-switch {
		justify-content: center;
		flex: none;
		padding: 0;
		border: 0;
		background: transparent;
	}
	.p-switch:focus-visible {
		outline: none;
	}
	.p-switch:focus-visible .p-track {
		box-shadow: var(--focus);
	}
	.p-switch[aria-checked="true"] .p-track {
		background: var(--accent);
	}
	.p-switch[aria-checked="true"]:hover .p-track,
	.p-switch[aria-checked="true"].is-hover .p-track {
		background: var(--accent-hover);
	}
	.p-switch[aria-checked="true"] .p-track::after {
		left: 14px;
	}
	.p-switch:disabled .p-track {
		opacity: 0.45;
	}
</style>
