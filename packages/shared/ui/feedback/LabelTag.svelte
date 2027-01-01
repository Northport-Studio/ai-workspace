<script lang="ts">
	import type { Snippet } from "svelte";

	/*
	 * Pane's label tag (`.p-label-tag`): an item's label as a small outlined pill with a dot in the label's own
	 * colour ("Bug", "Remote runs"). A kind or state is a `Badge`; a label people made up is this.
	 */
	interface Props {
		/** The label's colour, any CSS colour (a label token such as `var(--label-1)`, or a stored label colour). Unset: a neutral dot. */
		color?: string;
		/** Its name for screen readers when the text is shortened. */
		title?: string;
		class?: string;
		children: Snippet;
	}

	let { color, title, class: klass = "", children }: Props = $props();
</script>

<span class={["p-label-tag", klass]} style:--c={color} {title}>{@render children()}</span>
