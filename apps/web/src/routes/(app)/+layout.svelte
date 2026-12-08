<script lang="ts">
	import FeedbackHost from "#lib/feedback/FeedbackHost.svelte";
	import { feedback } from "#lib/feedback/feedback.svelte.ts";
	import { noPageZoom } from "#lib/no-page-zoom.ts";

	let { children } = $props();
</script>

<!-- Every signed-in route: the page itself is not zoomed by a pinch or Ctrl/⌘+wheel (the canvas keeps its own zoom). -->
<div class="contents" use:noPageZoom data-no-page-zoom>{@render children()}</div>
<FeedbackHost {feedback} />
