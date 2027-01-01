<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";

	/*
	 * Pane's sidebar group: a quiet label (`.p-side-label`) over a `nav.p-nav` of SidebarItems. The label names the
	 * landmark. `action` sits at the label's end (an add button). `class` and the rest go to the `nav`.
	 */
	interface Props extends Omit<HTMLAttributes<HTMLElement>, "children"> {
		label?: string;
		/** At the end of the label: a small icon button ("New project"). */
		action?: Snippet;
		children: Snippet;
	}

	let { label, action, children, class: klass, ...rest }: Props = $props();
</script>

{#if label}<div class="p-side-label">{label}{@render action?.()}</div>{/if}
<nav aria-label={label} {...rest} class={["p-nav", klass]}>
	{@render children()}
</nav>
