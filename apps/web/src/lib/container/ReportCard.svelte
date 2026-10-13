<script lang="ts">
	/*
	 * The Report card of a project's page: what the agent wrote up when the work was done (`.yard/report.md`), as it
	 * reads: what changed, pictures of it, what was checked, what a reviewer should look at. A long report is folded
	 * to its start. Its pictures load from the project's own directory and open in a lightbox; a file it names opens
	 * in Files. A closed project keeps its report: its pictures are read from the workspace's archive.
	 */
	import { untrack } from "svelte";
	import { reportParts } from "@yard/shared";
	import { ChatMessage, ImageLightbox, PageCard, Spinner } from "@yard/shared/ui";
	import "#lib/code/highlight.css";
	import { chatFilesOf, fileHref } from "#lib/chat/file-links.svelte.ts";
	import { ImageViewer, imagesAround } from "#lib/chat/image-viewer.svelte.ts";
	import { highlightFences, renderMarkdown } from "#lib/chat/markdown.ts";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { ProjectReport } from "./project-report.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		container: ContainerDto;
		/** The workspace's address. */
		base: string;
	}

	let { session, container, base }: Props = $props();

	const closed = $derived(!!container.closedAt);
	// One per project: another project's report never shows while this one's is read. Keyed on the id itself, not the
	// project: the project is a new object on every update while the agent works, and a new report would read again.
	const id = $derived(container.id);
	const report = $derived.by(() => {
		void id;
		return new ProjectReport();
	});
	const at = $derived(container.reportAt);
	$effect(() => {
		const current = report;
		const key = id;
		const written = at;
		untrack(() => void current.load(key, written));
	});

	// The files the report may name. A closed project has none left to open.
	const files = $derived(closed || !session.workspace ? null : chatFilesOf(session.workspace.id, container.slug));
	$effect(() => files?.use());

	/** A plain path inside the project's directory: nothing absolute, nothing that climbs out. */
	const inside = (path: string) => !!path && !/^[a-z][a-z0-9+.-]*:/i.test(path) && !path.startsWith("/") && !path.startsWith("~") && !path.split("/").includes("..");
	const hrefOf = $derived.by(() => {
		const current = files;
		const slug = container.slug;
		if (!current) return undefined;
		return (text: string) => {
			const target = current.resolve(text);
			return target ? fileHref(base, slug, target) : null;
		};
	});
	const srcOf = $derived.by(() => {
		const slug = container.slug;
		const archived = closed;
		return (text: string) => {
			const path = text.replace(/^(\.\/)+/, "");
			if (!inside(path)) return null;
			return archived ? session.fileUrl(`.archived/${slug}/${path}`) : session.fileUrl(path, slug);
		};
	});

	const parts = $derived(report.text ? reportParts(report.text) : null);
	/** Bumped when highlighted code for the report becomes available. */
	let highlighted = $state(0);
	const html = $derived.by(() => {
		void highlighted;
		return parts ? renderMarkdown(parts.body, { fileHref: hrefOf, workspaceUrl: srcOf }) : "";
	});
	$effect(() => {
		const text = parts?.body;
		if (!text) return;
		let current = true;
		void highlightFences(text).then((fresh) => {
			if (fresh && current) highlighted += 1;
		});
		return () => {
			current = false;
		};
	});

	// A long report is folded to its start; whether it is long is measured, not guessed from its length.
	const FOLDED = 420;
	let all = $state(false);
	let height = $state(0);
	const long = $derived(height > FOLDED + 80);

	const viewer = new ImageViewer();
	function clicked(event: MouseEvent) {
		const picture = event.target instanceof Element ? event.target.closest<HTMLElement>("a[data-chat-image]") : null;
		if (!picture || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		const { images, index } = imagesAround(picture);
		viewer.show(images, index);
	}

	const LINK = "min-h-6 self-start border-none bg-transparent p-0 text-small text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11";
</script>

{#if container.reportAt}
	<PageCard title="Report" id="report" data={{ "data-project-card": "report", "data-report-state": parts ? "read" : report.failed ? "error" : "loading" }}>
		{#snippet aside()}<span title={new Date(container.reportAt!).toLocaleString()}>Written by the agent {relativeTime(container.reportAt!)}</span>{/snippet}
		{#if parts}
			{#if parts.title}<h3 class="m-0 text-h3 font-bold text-fg [overflow-wrap:anywhere]" data-report-title>{parts.title}</h3>{/if}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -- the pictures inside are links: the keyboard follows them -->
			<div class={["relative min-w-0", long && !all && "overflow-hidden"]} style={long && !all ? `max-height:${FOLDED}px` : undefined} data-report-folded={long && !all ? "true" : "false"} onclick={clicked}>
				<div class="min-w-0 max-w-[80ch]" bind:clientHeight={height} data-chat-message data-report-body><ChatMessage role="assistant" {html} /></div>
				{#if long && !all}<div class="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-surface to-transparent" aria-hidden="true"></div>{/if}
			</div>
			{#if long}<button type="button" class={LINK} aria-expanded={all} data-report-more onclick={() => (all = !all)}>{all ? "Show less" : "Show all of the report"}</button>{/if}
			{#if closed}<p class="m-0 text-small text-fg-muted">The project is finished: the files the report names are in the workspace's archive.</p>{/if}
		{:else if report.failed}
			<p class="m-0 text-body text-fg-muted" data-report-error>The report cannot be read right now.</p>
		{:else}
			<p class="m-0 flex items-center gap-2 text-body text-fg-muted" role="status"><Spinner size={14} />Reading the report.</p>
		{/if}
	</PageCard>
	{#if viewer.open}
		<ImageLightbox images={viewer.images} index={viewer.index} comment="" onindex={(i) => viewer.go(i)} onclose={() => viewer.close()} onopen={() => viewer.close()} />
	{/if}
{/if}
