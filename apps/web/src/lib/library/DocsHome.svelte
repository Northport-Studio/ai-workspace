<script lang="ts">
	/*
	 * The Docs home: the docs of a project, or of every project, in sections (Recent, Starred, each folder, Drafted by
	 * agents, Research), as cards with a picture of their opening or as a list. Stateless: sections in, picks out.
	 */
	import { Banner, Button, type ContextMenuItem, EmptyState, Skeleton } from "@yard/shared/ui";
	import DocCard from "./DocCard.svelte";
	import type { DocsSection } from "./docs-home.ts";
	import type { DocRow } from "./docs.svelte.ts";

	interface Props {
		sections: DocsSection[];
		layout: "grid" | "list";
		loaded: boolean;
		/** Some docs could not be read: what is known stays, and this says why. */
		error?: string | null;
		onretry?: () => void;
		/** "Shed", or "all projects". */
		where: string;
		/** Something is searched for: an empty page says so. */
		query?: string;
		/** What an empty place says instead of "No docs yet". */
		empty?: { title: string; text: string };
		onnew?: () => void;
		href: (doc: DocRow) => string;
		/** A section's own page: every doc of a project, the research library. */
		moreHref: (section: DocsSection) => string | null;
		updated: (doc: DocRow) => string;
		starred: (doc: DocRow) => boolean;
		/** Names a doc's project, in the sections that hold several projects' docs. */
		projectOf?: (doc: DocRow) => string | undefined;
		menu: (doc: DocRow) => ContextMenuItem[];
		onmenu: (id: string, doc: DocRow, section: string) => void;
		/** The card being renamed. */
		renaming?: { id: string; section: string } | null;
		onrename: (doc: DocRow, title: string) => void;
		oncancelrename: () => void;
	}

	let { sections, layout, loaded, error = null, onretry, where, query = "", empty, onnew, href, moreHref, updated, starred, projectOf, menu, onmenu, renaming = null, onrename, oncancelrename }: Props = $props();
</script>

{#if error && loaded && sections.length}
	<div class="notice"><Banner tone="info">Some docs could not be read, so this is what they were last: {error}</Banner></div>
{/if}
{#if !loaded && !sections.length}
	<div class={["home", layout]} aria-busy="true" data-docs-loading>
		<div class="p-side-label"><Skeleton width="64px" /></div>
		<div class="docs">
			{#each [0, 1, 2, 3] as n (n)}<div class={layout === "grid" ? "p-card wait" : "wait"}><Skeleton width="70%" /><Skeleton width="45%" /></div>{/each}
		</div>
	</div>
{:else if !sections.length}
	{#if error}
		<EmptyState size="page" icon="circle-alert" title="Docs could not be read" data={{ "data-docs-unread": "" }}>
			{error}
			{#snippet action()}{#if onretry}<Button icon="refresh-cw" onclick={onretry}>Try again</Button>{/if}{/snippet}
		</EmptyState>
	{:else}
		<EmptyState size="page" icon="file-text" title={query ? `No docs match “${query}”` : (empty?.title ?? `No docs in ${where} yet`)} data={{ "data-docs-empty": "" }}>
			{query ? "Try another word, or clear the search." : (empty?.text ?? "A doc is a page your team and agents write together: specs, plans, notes. Agents read them when they work here.")}
			{#snippet action()}
				{#if onnew && !query && !empty}<Button variant="primary" icon="square-pen" onclick={onnew}>New doc</Button>{/if}
			{/snippet}
		</EmptyState>
	{/if}
{:else}
	<div class={["home", layout]} data-docs-list>
		{#each sections as section (section.key)}
			{@const more = moreHref(section)}
			<section aria-label={section.title} data-docs-section={section.key}>
				{#if sections.length > 1 || query || section.total > section.rows.length}
					<h2 class="p-side-label">
						{#if more}<a href={more}>{section.title}</a>{:else}{section.title}{/if}
						{#if more && section.total > section.rows.length}<a class="more" href={more}>Show all {section.total}</a>{/if}
					</h2>
				{/if}
				<div class="docs">
					{#each section.rows as doc (doc.id)}
						<DocCard
							{doc}
							{layout}
							href={href(doc)}
							updated={updated(doc)}
							starred={starred(doc)}
							project={section.projectId ? undefined : projectOf?.(doc)}
							menu={menu(doc)}
							onmenu={(id) => onmenu(id, doc, section.key)}
							renaming={renaming?.id === doc.id && renaming.section === section.key}
							onrename={(title) => onrename(doc, title)}
							{oncancelrename}
						/>
					{/each}
				</div>
			</section>
		{/each}
	</div>
{/if}

<style>
	.notice {
		padding: var(--s4) var(--s5) 0;
	}
	.home {
		display: flex;
		flex-direction: column;
		gap: var(--s5);
		padding: var(--s3) var(--s5) var(--s6);
	}
	h2 {
		margin: 0;
		padding-left: 0;
	}
	h2 a {
		color: inherit;
		text-decoration: none;
	}
	h2 a:hover {
		color: var(--text);
	}
	.more {
		margin-left: auto;
	}
	.grid .docs {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(232px, 1fr));
		gap: var(--s4);
	}
	.list {
		gap: var(--s4);
	}
	.list .docs {
		display: flex;
		flex-direction: column;
	}
	.wait {
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
		gap: var(--s2);
		height: 204px;
		padding: var(--s3);
	}
	.list .wait {
		height: 52px;
		justify-content: center;
	}
	@media (max-width: 767px) {
		.home {
			padding: var(--s2) var(--s4) var(--s6);
		}
		.grid .docs {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: var(--s3);
		}
	}
</style>
