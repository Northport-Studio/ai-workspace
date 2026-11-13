<script lang="ts">
	/* `/p/<id>`: a page reached by its private link, behind Yard's sign-in (docs/public/features/pages.md). */
	import { onMount } from "svelte";
	import { page as route } from "$app/state";
	import { Banner, Button, CommentThread, Icon, Spinner } from "@yard/shared/ui";
	import { threadItems } from "#lib/comments/thread-items.ts";
	import { LinkedPageState } from "#lib/pages/linked-page.svelte.ts";
	import { pinText } from "#lib/pages/pages.svelte.ts";

	const linked = new LinkedPageState(route.params.page ?? "");
	onMount(() => void linked.load());
	const p = $derived(linked.page);

	function frame(node: HTMLIFrameElement) {
		return { destroy: linked.attach(node) };
	}
</script>

<svelte:head><title>{p?.title ?? "Page"} · Yard</title></svelte:head>

<div class="flex min-h-dvh flex-col bg-bg text-fg" data-page="shared-page" data-shared-page={linked.missing ? "missing" : p ? "open" : "loading"}>
	{#if linked.missing}
		<main class="m-auto flex max-w-[480px] flex-col gap-3 p-6">
			<h1 class="m-0 text-h2 font-semibold">There is no page here</h1>
			<p class="m-0 text-body text-fg-muted">This link does not open a page for you: it was never shared with you, it was taken back, or the page is kept to its project.</p>
			<Button variant="secondary" href="/">Go to Yard</Button>
		</main>
	{:else if !p}
		<main class="m-auto flex items-center gap-2 text-small text-fg-muted">{#if linked.error}<Banner tone="red">{linked.error}</Banner>{:else}<Spinner />Opening the page{/if}</main>
	{:else}
		<header class="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
			<div class="flex min-w-0 flex-1 flex-col">
				<span class="truncate text-body font-semibold">{p.title}</span>
				<span class="truncate text-small text-fg-muted">{p.workspace.name} · {p.project.name} · <span class="font-mono">{p.path}</span>{#if p.pinned} · v{p.pinned.n || ""}{/if}</span>
			</div>
			{#if linked.projectHref}<Button variant="secondary" size="sm" href={linked.projectHref}><Icon name="layers" size={16} />Open in the project</Button>{/if}
		</header>
		<div class="flex min-h-0 flex-1 max-md:flex-col">
			<div class="min-w-0 flex-1 overflow-y-auto bg-bg-subtle">
				<p class="m-0 flex items-center gap-1 px-5 pt-3 text-small text-fg-muted"><Icon name="lock" size={13} />Rendered in a sandbox · no scripts from outside</p>
				{#if linked.src}
					<div class="px-5 pb-6 pt-3 max-sm:px-2">
						<iframe use:frame title={p.title} src={linked.src} sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" class="block w-full rounded-panel border border-line bg-surface" style="height:{linked.height}px" data-page-frame></iframe>
					</div>
				{/if}
			</div>
			<aside class="flex w-[320px] flex-none flex-col gap-3 border-l border-line p-4 max-md:w-full max-md:border-l-0 max-md:border-t" aria-label="Comments" data-page-panel="comments">
				<h2 class="m-0 text-body font-semibold">Comments</h2>
				{#each linked.threads as thread (thread.id)}
					<div class="flex flex-col gap-1 rounded-panel border p-2 {linked.active === thread.id ? 'border-accent' : 'border-line'}" data-page-thread={thread.id}>
						<button type="button" class="flex items-center gap-2 text-left text-small text-fg-muted" aria-label="Comment {linked.numberOf(thread)}: show it on the page" onclick={() => linked.focus(thread.id)}>
							<span class="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-warn text-small font-semibold text-accent-contrast">{linked.numberOf(thread)}</span>
						</button>
						<CommentThread
							quote={thread.anchor.quote}
							comments={threadItems(thread)}
							resolved={thread.resolved}
							resolvedBy={thread.resolvedBy?.name}
							canWrite
							draft={linked.drafts[thread.id] ?? ""}
							busy={linked.busy}
							ondraft={(text) => (linked.drafts = { ...linked.drafts, [thread.id]: text })}
							onreply={() => void linked.reply(thread)}
							onresolve={(resolved) => void linked.resolve(thread, resolved)}
						/>
					</div>
				{:else}
					{#if !linked.picked}<p class="m-0 text-small text-fg-muted">No comments yet.</p>{/if}
				{/each}
				{#if linked.picked}
					<div class="flex flex-col gap-1 rounded-panel border border-accent p-2" data-page-new-thread>
						<span class="text-small text-fg-muted">New comment {pinText(linked.picked)}</span>
						<CommentThread comments={[]} quote={linked.picked.quote} canWrite draft={linked.draft} busy={linked.busy} ondraft={(text) => (linked.draft = text)} onreply={() => void linked.submit()} oncancel={() => (linked.picked = null)} />
					</div>
				{/if}
				<Button variant={linked.pinning ? "primary" : "secondary"} size="sm" full pressed={linked.pinning} onclick={() => linked.togglePinning()} data-page-pin><Icon name="pin" size={16} />{linked.pinning ? "Click a place on the page…" : "Comment on the page"}</Button>
				<span class="text-small text-fg-muted">Select text or click to pin.</span>
				{#if linked.error}<Banner tone="red">{linked.error}</Banner>{/if}
			</aside>
		</div>
	{/if}
</div>
