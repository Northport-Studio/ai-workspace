<script lang="ts">
	/*
	 * The Pages tab: the list of the project's pages (`.html` and `.md` under `pages/`), or one page rendered with its
	 * comments and versions when the address names it (`?tab=pages&page=…`), and the Share dialog over either.
	 */
	import { Banner, Icon, Skeleton } from "@yard/shared/ui";
	import type { CommentMember } from "#lib/comments/thread-items.ts";
	import PagesTable from "./PagesTable.svelte";
	import PageShareDialog from "./PageShareDialog.svelte";
	import PageView from "./PageView.svelte";
	import type { PagesState } from "./pages.svelte.ts";

	interface Props {
		pages: PagesState;
		narrow: boolean;
		members: CommentMember[];
		me: string | undefined;
		onfiles: (path: string) => void;
	}

	let { pages, narrow, members, me, onfiles }: Props = $props();
	const index = $derived(pages.index.state);
</script>

{#if pages.path}
	<PageView {pages} {narrow} {members} {me} />
{:else}
	<div class="flex min-w-0 flex-col gap-4 px-6 py-5 max-sm:px-4" data-pages-list>
		<div class="flex flex-col gap-1">
			<h2 class="m-0 text-h3 font-semibold">Pages</h2>
			<p class="m-0 max-w-[640px] text-small text-fg-muted">HTML and Markdown the agents wrote under <span class="font-mono">pages/</span>. Shown rendered, with versions and comments. Only people signed in to this workspace can open them.</p>
		</div>
		{#if !index.loaded}
			<div class="flex flex-col gap-2" aria-busy="true">{#each [80, 64, 72] as width (width)}<Skeleton width="{width}%" />{/each}</div>
		{:else}
			{#if index.error}<Banner tone="red">{index.error}</Banner>{/if}
			{#if !index.runnerOnline}<Banner tone="amber">The runner is offline: only pages that were shared or commented on are listed, and none can be shown until it is back.</Banner>{/if}
			{#if index.pages.length}
				<PagesTable
					pages={index.pages}
					canEdit={pages.canEdit}
					onopen={(path) => pages.open(path)}
					onshare={(path) => void pages.openShare(path)}
					onversions={(path) => pages.open(path, "versions")}
					{onfiles}
				/>
			{/if}
			<div class="flex max-w-[720px] items-start gap-2 rounded-panel bg-accent-subtle px-4 py-3 text-small text-fg" data-pages-hint>
				<Icon name="file-text" size={16} class="mt-[2px] flex-none text-accent-text" />
				<span>Any <span class="font-mono">.html</span> or <span class="font-mono">.md</span> file in <span class="font-mono">pages/</span> shows here. Agents in this workspace write their reports, pages and dashboards there instead of publishing them on claude.ai.</span>
			</div>
		{/if}
	</div>
{/if}

{#if pages.share && pages.shareDraft}
	<PageShareDialog
		share={pages.share}
		draft={pages.shareDraft}
		versions={pages.shareVersions}
		people={pages.orgPeople}
		busy={pages.shareBusy}
		onchange={(draft) => (pages.shareDraft = draft)}
		oncopy={(link) => void pages.copyLink(link)}
		onsave={() => void pages.saveShare()}
		onclose={() => pages.closeShare()}
	/>
{/if}
