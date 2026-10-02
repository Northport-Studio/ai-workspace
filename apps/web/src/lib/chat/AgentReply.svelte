<script lang="ts">
	import { ChatMessage } from "@horus/shared/ui";
	import "#lib/code/highlight.css";
	import { hideOpenQuestions, highlightFences, renderMarkdown } from "./markdown.ts";

	interface Props {
		/** The reply as the agent wrote it (markdown). */
		text: string;
		/** Still arriving: a caret follows the text and code is not highlighted yet. */
		streaming?: boolean;
	}

	let { text, streaming = false }: Props = $props();

	/** Bumped when highlighted code for this reply becomes available. */
	let highlighted = $state(0);

	const html = $derived.by(() => {
		void highlighted;
		return renderMarkdown(streaming ? hideOpenQuestions(text) : text);
	});

	$effect(() => {
		if (streaming) return;
		let current = true;
		void highlightFences(text).then((fresh) => {
			if (fresh && current) highlighted += 1;
		});
		return () => {
			current = false;
		};
	});
</script>

<ChatMessage role="assistant" {html} {streaming} />
