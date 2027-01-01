<script lang="ts" module>
	export interface BulkAction {
		id: string;
		label: string;
		/** A Lucide id. */
		icon?: import("../icons.ts").IconName;
		/** Destroys something: the danger colour. */
		danger?: boolean;
		disabled?: boolean;
	}
</script>

<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import Icon from "../Icon.svelte";

	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
		/** How many rows are selected; the bar is not drawn at 0. */
		count: number;
		/** The count's words: "3 selected" by default. */
		text?: string;
		actions: BulkAction[];
		/** `inline` a band over the list, `float` a raised bar at the bottom of its (positioned) container. */
		placement?: "inline" | "float";
		onaction?: (id: string) => void;
		/** Clears the selection: the close button, and Esc anywhere in the bar. */
		onclear?: () => void;
	}

	let { count, text, actions, placement = "float", onaction, onclear, class: cls, ...rest }: Props = $props();

	/* One Tab stop: Left and Right move between the actions (a toolbar), Home and End to the ends; Esc clears. */
	function onkeydown(e: KeyboardEvent) {
		if (e.key === "Escape" && onclear) {
			e.preventDefault();
			onclear();
			return;
		}
		const bar = e.currentTarget as HTMLElement;
		const buttons = [...bar.querySelectorAll<HTMLButtonElement>("button:not([disabled])")];
		const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
		const to = e.key === "ArrowRight" ? at + 1 : e.key === "ArrowLeft" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : null;
		if (to === null || !buttons.length) return;
		e.preventDefault();
		buttons[(to + buttons.length) % buttons.length]!.focus();
	}
</script>

{#if count > 0}
	<div {...rest} class={["p-bulkbar", placement, cls]} role="toolbar" aria-label="{count} selected" tabindex="-1" {onkeydown}>
		<span class="p-bulk-count" aria-live="polite">{text ?? `${count} selected`}</span>
		{#each actions as a, i (a.id)}
			<button type="button" class={["p-tbtn", { danger: a.danger }]} tabindex={i === 0 ? 0 : -1} disabled={a.disabled} onclick={() => onaction?.(a.id)}>
				{#if a.icon}<Icon name={a.icon} class="p-i" />{/if}{a.label}
			</button>
		{/each}
		{#if onclear}
			<button type="button" class="p-ib sm" tabindex="-1" aria-label="Clear selection" data-tip="Clear selection (Esc)" onclick={onclear}><Icon name="x" class="p-i" /></button>
		{/if}
	</div>
{/if}

<style>
	/* Pane takes the body's 13px for granted; Yard's body is 16px. */
	.p-bulkbar {
		font-size: var(--text-md);
	}
</style>
