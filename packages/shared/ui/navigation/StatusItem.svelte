<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	/*
	 * Pane's `.p-status-item`: one fact in the status bar (branch, sync, problems). A button when `onpress` is set,
	 * else a span. `tone` colours the icon (and for `err` the word): never the only sign, the label says it too.
	 */
	interface Props extends Omit<HTMLAttributes<HTMLElement>, "children"> {
		/** Optional: a cursor position or an encoding reads as words alone. */
		icon?: IconName;
		label: string;
		tone?: "ok" | "warn" | "err";
		onpress?: () => void;
	}

	let { icon, label, tone, onpress, class: klass, ...rest }: Props = $props();
</script>

{#if onpress}
	<button {...rest} type="button" class={["p-status-item", tone, klass]} onclick={() => onpress?.()}>{#if icon}<Icon name={icon} class="p-i" />{/if}{label}</button>
{:else}
	<span {...rest} class={["p-status-item", tone, klass]}>{#if icon}<Icon name={icon} class="p-i" />{/if}{label}</span>
{/if}
