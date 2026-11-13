<script lang="ts">
	/*
	 * One page, rendered: the bar (back, title and path, the version picker, Comments, Open, Share), the page in a frame
	 * on the project's pages host, and beside it the comments pinned to it or its versions. On a phone the panel is a
	 * sheet over the page. All state is `PagesState`; this draws it.
	 */
	import { Banner, Button, CommentThread, Icon, IconButton, Segmented } from "@yard/shared/ui";
	import { threadProps, newThreadProps } from "#lib/comments/thread-items.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { pinText, type PagesState } from "./pages.svelte.ts";

	interface Props {
		pages: PagesState;
		/** Below the tablet breakpoint: the panel is a sheet over the page. */
		narrow: boolean;
		members: import("#lib/comments/thread-items.ts").CommentMember[];
		me: string | undefined;
	}

	let { pages, narrow, members, me }: Props = $props();
	const page = $derived(pages.current);
	const latest = $derived(pages.versions[0] ?? null);
	const showPanel = $derived(!narrow || pages.sheetOpen);

	function frame(node: HTMLIFrameElement) {
		const off = pages.attach(node);
		return { destroy: off };
	}
	const versionWord = (n: number) => (latest && n === latest.n ? "Latest" : undefined);
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-page-view={pages.path}>
	<div class="flex min-w-0 flex-none flex-wrap items-center gap-2 border-b border-line px-4 py-2 max-sm:px-3" data-page-bar>
		<IconButton label="All pages" variant="bare" size={28} onclick={() => pages.back()}><Icon name="chevron-left" size={18} /></IconButton>
		<div class="flex min-w-0 flex-1 flex-col max-sm:basis-[calc(100%-44px)]">
			<span class="truncate text-body font-semibold text-fg">{page?.title ?? pages.path}</span>
			<span class="truncate font-mono text-small text-fg-muted">{pages.path}</span>
		</div>
		<Button variant="secondary" size="sm" pressed={pages.panel === "versions" && showPanel} haspopup="dialog" label="Versions: {pages.pickerLabel}" onclick={() => { pages.panel = "versions"; pages.sheetOpen = true; }} data-page-versions-button>
			<Icon name="history" size={16} />{pages.pickerLabel}<Icon name="chevron-down" size={14} />
		</Button>
		<Button variant="secondary" size="sm" pressed={pages.panel === "comments" && showPanel} label="Comments, {pages.openCount} open" onclick={() => { pages.panel = "comments"; pages.sheetOpen = true; }} data-page-comments-button>
			<Icon name="comment" size={16} />Comments{#if pages.openCount}<span class="ml-1 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-warn-bg px-1 text-small text-warn-text">{pages.openCount}</span>{/if}
		</Button>
		<Button variant="secondary" size="sm" onclick={() => void pages.openInTab()} data-page-open><Icon name="external" size={16} />Open</Button>
		<Button variant="primary" size="sm" haspopup="dialog" onclick={() => void pages.openShare()} data-page-share><Icon name="link" size={16} />Share</Button>
	</div>

	<div class="relative flex min-h-0 min-w-0 flex-1">
		<div class="min-h-0 min-w-0 flex-1 overflow-y-auto bg-bg-subtle" data-scroll>
			<p class="m-0 flex items-center gap-1 px-5 pt-3 text-small text-fg-muted max-sm:px-3"><Icon name="lock" size={13} />Rendered in a sandbox · no scripts from outside</p>
			{#if pages.frameError}
				<div class="p-5 max-sm:p-3"><Banner tone="red" data-page-error="">{pages.frameError}</Banner></div>
			{:else if !pages.index.state.hostEnabled}
				<div class="p-5 max-sm:p-3"><Banner tone="amber">This Yard has no preview domain set up (PREVIEW_URL), which pages are shown on.</Banner></div>
			{:else if pages.frame}
				<div class="px-5 pb-6 pt-3 max-sm:px-2">
					{#key pages.frame.key}
						<iframe
							use:frame
							title={page?.title ?? "Page"}
							src={pages.frame.src}
							sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
							referrerpolicy="no-referrer"
							class="block w-full rounded-panel border border-line bg-surface"
							style="height:{pages.height}px"
							data-page-frame
						></iframe>
					{/key}
				</div>
			{/if}
		</div>

		{#if showPanel}
			<aside class="flex min-h-0 w-[300px] flex-none flex-col border-l border-line bg-bg max-md:absolute max-md:inset-x-0 max-md:bottom-0 max-md:top-auto max-md:h-[70%] max-md:w-full max-md:rounded-t-panel max-md:border-l-0 max-md:border-t max-md:shadow-overlay" aria-label={pages.panel === "versions" ? "Versions" : "Comments"} data-page-panel={pages.panel}>
				<div class="flex flex-none items-center gap-2 px-4 pb-2 pt-3">
					<h2 class="m-0 flex-1 text-body font-semibold">{pages.panel === "versions" ? "Versions" : "Comments"}</h2>
					{#if pages.panel === "comments"}
						<span class="text-small text-fg-muted">{pages.openCount} open</span>
					{:else if pages.older}
						<Segmented size="sm" role="radio" label="Show" items={[{ value: "changes", label: "Changes" }, { value: "whole", label: "Whole page" }]} value={pages.compareMode} onchange={(v) => pages.setCompareMode(v as "changes" | "whole")} />
					{/if}
					{#if narrow}<IconButton label="Close" variant="bare" size={28} onclick={() => (pages.sheetOpen = false)}><Icon name="close" size={16} /></IconButton>{/if}
				</div>

				{#if pages.panel === "versions"}
					<ol class="m-0 flex min-h-0 flex-1 list-none flex-col gap-2 overflow-y-auto px-4 pb-3" aria-label="Versions" data-page-versions>
						{#each pages.versions as version (version.sha)}
							{@const isLatest = latest?.sha === version.sha}
							{@const picked = pages.older?.sha === version.sha}
							<li>
								<button
									type="button"
									class="flex w-full flex-col gap-1 rounded-panel border px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-focus {isLatest ? 'border-accent bg-accent-subtle' : picked ? 'border-dashed border-line-strong' : 'border-line hover:bg-surface-hover'}"
									aria-current={picked || (isLatest && !pages.older) ? "true" : undefined}
									aria-label="Version {version.n}{isLatest ? ', latest' : ''}: {version.message}, {relativeTime(version.date)} by {version.author}"
									onclick={() => pages.pickVersion(isLatest ? null : version.n)}
									data-page-version-card={version.n}
								>
									<span class="flex items-center gap-2"><b class="text-body">v{version.n}</b>{#if versionWord(version.n)}<span class="rounded-full border border-line px-2 text-small text-fg-muted">Latest</span>{:else if picked}<span class="rounded-full border border-line px-2 text-small text-fg-muted">Compared with</span>{/if}</span>
									<span class="text-small text-fg">{version.message.startsWith("Page: ") || version.message.startsWith("Pages: ") ? "Saved" : version.message}</span>
									<span class="text-small text-fg-muted">{relativeTime(version.date)} · {version.author}</span>
								</button>
							</li>
						{:else}
							<li class="text-small text-fg-muted">No version kept yet: one is kept a few seconds after the file is saved.</li>
						{/each}
					</ol>
					<div class="flex flex-none flex-col gap-2 border-t border-line px-4 py-3">
						{#if pages.older && pages.canEdit}
							{@const older = pages.older}
							<span><Button variant="secondary" size="sm" loading={pages.restoring} onclick={() => void pages.restore(older)} data-page-restore>Restore v{older.n}</Button></span>
						{/if}
						<p class="m-0 text-small text-fg-muted">Every save of the file is a version; comments stay on the version they were made on.</p>
					</div>
				{:else}
					<div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-3" data-page-threads>
						{#each pages.threads as thread (thread.id)}
							{@const n = pages.numberOf(thread)}
							{@const note = pages.versionNote(thread)}
							{@const sent = pages.sentLabel(thread)}
							<div class="flex flex-col gap-1 rounded-panel border p-2 {pages.active === thread.id ? 'border-accent' : 'border-line'}" data-page-thread={thread.id}>
								<button type="button" class="flex items-center gap-2 text-left text-small text-fg-muted" aria-label="Comment {n}: show it on the page" onclick={() => pages.focus(thread.id)}>
									<span class="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-warn text-small font-semibold text-accent-contrast">{n}</span>
									<span class="truncate">{pages.titleOf(thread)}</span>
									{#if note}<span class="rounded-full border border-line px-2">{note}</span>{/if}
								</button>
								<CommentThread
									quote={thread.anchor.quote}
									{...threadProps(pages.comments, thread, { members, me, canWrite: true })}
									onreply={() => void pages.answer(thread.id)}
									onresolve={(resolved) => void pages.resolve(thread.id, resolved)}
									ondelete={(id) => void pages.remove(id)}
								/>
								{#if sent}<span class="self-start rounded-full border border-line px-2 text-small text-fg-muted" data-page-sent>{sent}</span>{/if}
							</div>
						{:else}
							{#if !pages.picked}<p class="m-0 text-small text-fg-muted">No comments yet. Select text on the page, or press “Comment on the page” and click a place.</p>{/if}
						{/each}
						{#if pages.picked}
							{@const picked = pages.picked}
							<div class="flex flex-col gap-1 rounded-panel border border-accent p-2" data-page-new-thread>
								<span class="text-small text-fg-muted">New comment {pinText(picked)}</span>
								<CommentThread
									{...newThreadProps(pages.comments, pages.composeKey, () => ({ kind: "page", path: pages.path!, sha: null, x: picked.x, y: picked.y }), { members, me, quote: picked.quote })}
									onreply={() => void pages.submit()}
									oncancel={() => pages.cancelPick()}
								/>
							</div>
						{/if}
					</div>
					<div class="flex flex-none flex-col gap-1 border-t border-line px-4 py-3">
						<Button variant={pages.pinning ? "primary" : "secondary"} size="sm" full pressed={pages.pinning} onclick={() => pages.togglePinning()} data-page-pin>
							<Icon name="pin" size={16} />{pages.pinning ? "Click a place on the page…" : "Comment on the page"}
						</Button>
						<span class="text-small text-fg-muted">Select text or click to pin. {pages.agentName === "the agent" ? "Name an agent with @ in a comment" : `Write @${pages.agentName} in a comment`} to send it to the project chat.</span>
					</div>
				{/if}
			</aside>
		{/if}
	</div>
</div>
