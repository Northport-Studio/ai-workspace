<script lang="ts">
	import { FeedbackDialog } from "@yard/shared/ui";
	import type { FeedbackState } from "./feedback.svelte.ts";

	let { feedback }: { feedback: FeedbackState } = $props();
</script>

<!-- The one Send feedback dialog of the app: every Feedback button and menu row opens it through `feedback.show`. -->
{#if feedback.open}
	<FeedbackDialog kind={feedback.kind} title={feedback.title} body={feedback.body} page={feedback.page} sending={feedback.sending} error={feedback.error} onchange={(v) => feedback.change(v)} onsubmit={() => void feedback.send()} onclose={() => (feedback.open = false)} />
{/if}
