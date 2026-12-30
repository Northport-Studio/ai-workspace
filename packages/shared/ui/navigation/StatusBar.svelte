<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";

	/*
	 * Pane's `.p-statusbar`: the 24px bar at the foot of the window, StatusItems at the start and `right` at the end.
	 * Presentational only: what it shows comes from the caller.
	 */
	interface Props extends Omit<HTMLAttributes<HTMLElement>, "children"> {
		children: Snippet;
		right?: Snippet;
	}

	let { children, right, class: klass, ...rest }: Props = $props();
</script>

<footer {...rest} class={["p-statusbar", klass]}>
	{@render children()}
	{#if right}<span class="p-right">{@render right()}</span>{/if}
</footer>
