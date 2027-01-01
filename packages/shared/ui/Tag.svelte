<script lang="ts">
	import type { Snippet } from "svelte";
	import Badge, { type BadgeTone } from "./feedback/Badge.svelte";

	interface Props {
		/** A neutral kind label in sentence case: "Note", "Repository", "File", "Read-only". Pane's `Badge`, outlined unless a tone is given. */
		tone?: BadgeTone;
		class?: string;
		children: Snippet;
	}

	let { tone = "outline", class: klass = "", children }: Props = $props();
</script>

<Badge {tone} class={klass}>{@render children()}</Badge>
