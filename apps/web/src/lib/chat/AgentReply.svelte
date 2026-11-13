<script lang="ts">
	import { ChatMessage } from "@yard/shared/ui";
	import "#lib/code/highlight.css";
	import { hideOpenQuestions, highlightFences, renderMarkdown, type RenderOptions } from "./markdown.ts";

	interface Props {
		/** The reply as the agent wrote it (markdown). */
		text: string;
		/** Still arriving: a caret follows the text and code is not highlighted yet. */
		streaming?: boolean;
		/** Where a file name in the reply leads, or null when it is not a file that exists. Without it nothing is linked. */
		fileHref?: (text: string) => string | null;
		/** Where a workspace path in the reply loads from (images, video, audio, relative links), or null to leave it as written. Without it nothing is drawn. */
		fileSrc?: (path: string) => string | null;
		/** Links to the workspace's repositories on GitHub, as chips (`lib/github/links.svelte.ts`). */
		githubPill?: RenderOptions["githubPill"];
		pageCard?: RenderOptions["pageCard"];
		referencePill?: RenderOptions["referencePill"];
		/** `[[block:…]]`, `[[file:…]]` and other references, as mention chips. */
		referenceChip?: RenderOptions["referenceChip"];
		/** Pictures the turn made that the text only names: shown after it as a gallery (`turn-images.ts`). */
		moreImages?: string[];
	}

	let { text, streaming = false, fileHref, fileSrc, githubPill, referencePill, referenceChip, moreImages, pageCard }: Props = $props();

	/** Bumped when highlighted code for this reply becomes available. */
	let highlighted = $state(0);

	const html = $derived.by(() => {
		void highlighted;
		const shown = streaming ? hideOpenQuestions(text) : text;
		return renderMarkdown(shown, { fileHref, workspaceUrl: fileSrc, githubPill, referencePill, referenceChip, pageCard, moreImages: streaming ? undefined : moreImages });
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
