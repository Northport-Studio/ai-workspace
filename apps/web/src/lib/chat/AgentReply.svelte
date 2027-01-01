<script lang="ts">
	import { ChatMessage, ViewCard } from "@yard/shared/ui";
	import { chatViewScope, splitViewFences } from "@yard/shared/view";
	import { hideOpenQuestions, highlightFences, renderMarkdown, type RenderOptions } from "./markdown.ts";
	import { exampleMentions } from "./object-references.ts";
	import { modelFormat, modelMentions } from "#lib/model/model-file.ts";
	import ModelPreview from "#lib/model/ModelPreview.svelte";
	import ExampleEmbed from "#lib/research/examples/ExampleEmbed.svelte";
	import type { ExampleEmbedSource } from "#lib/research/examples/example-embeds.svelte.ts";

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
		/** `[[run:…]]`, `[[example:…]]` and the other object references `#` writes, as chips that open their previews. */
		objectChip?: RenderOptions["objectChip"];
		/** Research examples the reply links to, as cards that open the example viewer here; without it they stay links. */
		examples?: ExampleEmbedSource | null;
		/** An example's own page. */
		exampleHref?: (id: string) => string | null;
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

	let { text, streaming = false, fileHref, fileSrc, githubPill, referencePill, referenceChip, objectChip, examples = null, exampleHref, moreImages, version, onsaveview }: Props = $props();

	/** Model files the reply names that load from the workspace: a "View in 3D" card each, once the reply is done. */
	const models = $derived.by(() => {
		if (streaming || !src) return [];
		const from = src;
		return modelMentions(text).flatMap((path) => {
			const format = modelFormat(path);
			const url = from(path);
			return format && url ? [{ path, format, url, href: fileHref?.(path) ?? null }] : [];
		});
	});
	const linked = $derived(streaming || !examples ? [] : exampleMentions(text));

	/** The reply cut at its views (docs/public/mods/views.md, "Views in a chat"); one text part when it has none. */
	const parts = $derived(text.includes("```view") ? splitViewFences(text) : null);
	const theme = $derived(typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light");

	const src = $derived.by(() => {
		const from = fileSrc;
		if (!from || !version) return from;
		const tag = `v=${encodeURIComponent(version)}`;
		return (path: string) => {
			const url = from(path);
			if (!url || /^(data|blob):/.test(url)) return url;
			return `${url}${url.includes("?") ? "&" : "?"}${tag}`;
		};
	});

	/** Bumped when highlighted code for this reply becomes available. */
	let highlighted = $state(0); // ui-state: bumped to draw again with the highlighted code

	const html = $derived.by(() => {
		void highlighted;
		const shown = streaming ? hideOpenQuestions(text) : text;
		return renderMarkdown(shown, { fileHref, workspaceUrl: src, githubPill, referencePill, referenceChip, objectChip, moreImages: streaming ? undefined : moreImages });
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
	{@const render = (part: string) => renderMarkdown(part, { fileHref, workspaceUrl: src, githubPill, referencePill, referenceChip, objectChip })}
	<div class="flex min-w-0 flex-col gap-2">
		{#each parts as part, i (i)}
			{#if part.kind === "view"}
				<ViewCard view={part.view} scope={chatViewScope(part.view)} markdown={renderMarkdown} {theme} onsave={onsaveview ? () => onsaveview(part.source) : undefined} />
			{:else if part.kind === "bad-view"}
				<ChatMessage role="assistant" html={render(part.text)} />
				<p class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-chat-view-error>This view could not be drawn: {part.message}</p>
			{:else}
				<ChatMessage role="assistant" html={render(part.text)} streaming={streaming && i === parts.length - 1} />
			{/if}
		{/each}
		{#if !streaming && moreImages?.length}<ChatMessage role="assistant" html={renderMarkdown("", { workspaceUrl: src, moreImages })} />{/if}
	</div>
{:else}
	<ChatMessage role="assistant" {html} {streaming} />
{/if}
<!-- Model files the reply names, and research examples it links to: each opens its viewer here. -->
{#if models.length || linked.length}
	<div class="flex min-w-0 flex-col gap-2 pt-2" data-reply-embeds>
		{#each models as m (m.path)}
			<ModelPreview src={m.url} format={m.format} name={m.path.split("/").pop() ?? m.path} href={m.href} />
		{/each}
		{#if examples}
			{#each linked as e (e.id)}
				<ExampleEmbed id={e.id} title={e.title} href={exampleHref?.(e.id) ?? null} shown={examples.state(e.id)} onopen={() => examples.open(e.id)} readText={examples.readText} readUrl={examples.readUrl} />
			{/each}
		{/if}
	</div>
{/if}
