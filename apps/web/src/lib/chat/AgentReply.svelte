<script lang="ts">
	import { ChatMessage, ViewCard } from "@yard/shared/ui";
	import { chatViewScope, splitViewFences } from "@yard/shared/view";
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
		referencePill?: RenderOptions["referencePill"];
		/** `[[block:…]]`, `[[file:…]]` and other references, as mention chips. */
		referenceChip?: RenderOptions["referenceChip"];
		/** Pictures the turn made that the text only names: shown after it as a gallery (`turn-images.ts`). */
		moreImages?: string[];
		/**
		 * What this reply's pictures are loaded as (the message's id): each reply asks for a file at an address of its own,
		 * so a later reply that names a file the agent changed since draws it anew instead of the earlier copy the
		 * browser kept, and an earlier reply keeps what it showed while the page is open.
		 */
		version?: string;
		/** "Save to mod" on a view the reply drafted (```` ```view ````): its source. Without it, views only show. */
		onsaveview?: (source: Record<string, unknown>) => void;
	}

	let { text, streaming = false, fileHref, fileSrc, githubPill, referencePill, referenceChip, moreImages, version, onsaveview }: Props = $props();

	/** The reply cut at its views (docs/public/mods/views.md, "Views in a chat"); one text part when it has none. */
	const parts = $derived(text.includes("```view") ? splitViewFences(text) : null);
	const theme = $derived(typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light");

	const src = $derived.by(() => {
		const from = fileSrc;
		if (!from || !version) return from;
		const tag = `v=${encodeURIComponent(version)}`;
		return (path: string) => {
			const url = from(path);
			return url ? `${url}${url.includes("?") ? "&" : "?"}${tag}` : null;
		};
	});

	/** Bumped when highlighted code for this reply becomes available. */
	let highlighted = $state(0); // ui-state: bumped to draw again with the highlighted code

	const html = $derived.by(() => {
		void highlighted;
		const shown = streaming ? hideOpenQuestions(text) : text;
		return renderMarkdown(shown, { fileHref, workspaceUrl: src, githubPill, referencePill, referenceChip, moreImages: streaming ? undefined : moreImages });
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

{#if parts && parts.some((part) => part.kind !== "text")}
	{@const render = (part: string) => renderMarkdown(part, { fileHref, workspaceUrl: src, githubPill, referencePill, referenceChip })}
	<div class="flex min-w-0 flex-col gap-2">
		{#each parts as part, i (i)}
			{#if part.kind === "view"}
				<ViewCard view={part.view} scope={chatViewScope(part.view)} markdown={renderMarkdown} {theme} onsave={onsaveview ? () => onsaveview(part.source) : undefined} />
			{:else if part.kind === "bad-view"}
				<ChatMessage role="assistant" html={render(part.text)} />
				<p class="text-small text-fg-muted" data-chat-view-error>This view could not be drawn: {part.message}</p>
			{:else}
				<ChatMessage role="assistant" html={render(part.text)} streaming={streaming && i === parts.length - 1} />
			{/if}
		{/each}
		{#if !streaming && moreImages?.length}<ChatMessage role="assistant" html={renderMarkdown("", { workspaceUrl: src, moreImages })} />{/if}
	</div>
{:else}
	<ChatMessage role="assistant" {html} {streaming} />
{/if}
