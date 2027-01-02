<script lang="ts" module>
	import type { AskedView, ResearchGroup } from "./views.ts";

	export interface ResearchAskBox {
		topic: string;
		sending: boolean;
		error: string | null;
		/** Outside one project: where the agent works, chosen from these. */
		projects?: { value: string; label: string }[];
		project?: string | null;
	}

	export interface ResearchHomeProps {
		/** Null for people who can only read. */
		ask: ResearchAskBox | null;
		ontopic?: (topic: string) => void;
		onproject?: (projectId: string) => void;
		onask?: () => void;
		/** What is being researched now, newest first. */
		asked: AskedView[];
		/** The research by topic. */
		groups: ResearchGroup[];
		/** How much there is before the search and the topic chosen. */
		total: number;
		query: string;
		onquery: (query: string) => void;
		/** Only one topic is shown: its name, and the way back to all. */
		only?: { name: string; href: string } | null;
		loaded: boolean;
		error?: string | null;
	}
</script>

<script lang="ts">
	/*
	 * The Research page, of a project or of everything: one box to say what should be researched, what agents are
	 * researching now (each opens its chat), and the research there is by topic, with a search. Stateless.
	 */
	import { Button, EmptyState, Icon, SearchField, Select, Spinner, Status, TextArea } from "@yard/shared/ui";
	import ScopeChip from "./ScopeChip.svelte";

	let { ask, ontopic, onproject, onask, asked, groups, total, query, onquery, only = null, loaded, error = null }: ResearchHomeProps = $props();

	function keydown(event: KeyboardEvent) {
		// Enter asks, as in a chat; Shift+Enter is a new line.
		if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
		event.preventDefault();
		onask?.();
	}
</script>

<div class="home" data-research-library>
	<h1>Research</h1>
	{#if ask}
		<div class="ask" data-field="box" data-research-ask>
			<TextArea value={ask.topic} ariaLabel="What should be researched?" placeholder="What should be researched? A topic, a question or a direction" rows={2} maxRows={8} autosize bare oninput={(v) => ontopic?.(v)} onkeydown={keydown} data={{ "data-research-topic": true }} />
			<div class="foot">
				{#if ask.projects && ask.projects.length > 1}
					<Select size="sm" label="Project" hideLabel value={ask.project ?? ""} options={ask.projects} onchange={(v) => onproject?.(v)} />
				{/if}
				<span class="p-sm p-c3 hint">An agent finds the sources, files the result under a topic and links what is related.</span>
				<Button variant="primary" size="sm" icon="telescope" loading={ask.sending} disabled={!ask.topic.trim() || ask.sending} onclick={() => onask?.()}>Research</Button>
			</div>
		</div>
		{#if ask.error}<p class="problem" role="alert" data-research-ask-error>{ask.error}</p>{/if}
	{/if}

	{#each [{ title: "Being researched", rows: asked.filter((a) => a.open) }, { title: "Just researched", rows: asked.filter((a) => !a.open) }].filter((s) => s.rows.length) as part (part.title)}
		<section aria-label={part.title}>
			<h2>{part.title}</h2>
			<ul data-research-asked>
				{#each part.rows as a (a.key)}
					<li>
						<svelte:element this={a.href ? "a" : "div"} class="row" href={a.href} data-research-chat={a.chatId}>
							<span class="main">
								<span class="name">{a.topic}</span>
								<span class="p-sm p-c2 sub">{a.detail}</span>
							</span>
							<Status variant="plain" label={a.label} tone={a.tone} spin={a.working} />
						</svelte:element>
					</li>
				{/each}
			</ul>
		</section>
	{/each}

	{#if error}
		<p class="problem" role="alert">The research could not be read: {error}</p>
	{/if}
	{#if !loaded}
		{#if !error}<div class="wait"><Spinner size={18} /></div>{/if}
	{:else if total === 0}
		{#if !error}<EmptyState title="No research yet" icon="book-open" size="page">{asked.some((a) => a.open) ? "What the agent finds shows here once it is written." : ask ? "Ask for something above. What agents find is kept here, by topic." : "What agents research is kept here, by topic."}</EmptyState>{/if}
	{:else}
		<div class="find">
			{#if only}
				<h2>{only.name}</h2>
				<a class="p-sm" href={only.href}>All topics</a>
			{/if}
			<SearchField value={query} placeholder="Search research" onchange={onquery} class="search" />
		</div>
		{#each groups as group (group.name)}
			<section aria-label={group.name} data-research-group={group.name}>
				{#if !only || group.name !== only.name}<h2>{group.name}</h2>{/if}
				<ul>
					{#each group.rows as r (r.id)}
						<li>
							<a class="row" href={r.href} data-research-row={r.id}>
								<span class="main">
									<span class="name">{r.title}</span>
									{#if r.summary}<span class="summary p-c2">{r.summary}</span>{/if}
									<span class="p-sm p-c3 sub">{r.detail}{#if r.due} · <span class="due">{r.due}</span>{/if}</span>
								</span>
								{#if r.chip}<ScopeChip chip={r.chip} />{/if}
							</a>
						</li>
					{/each}
				</ul>
			</section>
		{:else}
			<EmptyState title="Nothing found" size="page" icon="search">No research matches “{query}”.</EmptyState>
		{/each}
	{/if}
</div>

<style>
	.home {
		display: flex;
		flex-direction: column;
		gap: var(--s5);
		width: 100%;
		max-width: 760px;
		margin: 0 auto;
		padding: var(--s6) var(--s4) 80px;
	}
	h1 {
		margin: 0;
		font-size: var(--text-2xl);
		font-weight: 600;
	}
	h2 {
		margin: 0;
		font-size: var(--text-md);
		font-weight: 600;
	}
	.ask {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		padding: var(--s3);
		border-radius: var(--r-3);
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--line-strong);
	}


	.foot {
		display: flex;
		align-items: center;
		gap: var(--s3);
		flex-wrap: wrap;
	}
	.hint {
		flex: 1 1 200px;
		min-width: 0;
	}
	.problem {
		margin: 0;
		color: var(--danger-text);
	}
	section {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	ul {
		display: flex;
		flex-direction: column;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li + li {
		border-top: 1px solid var(--line);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s1) var(--s3);
		padding: var(--s3) var(--s2);
		margin: 0 calc(-1 * var(--s2));
		border-radius: var(--r-2);
		color: inherit;
		text-decoration: none;
	}
	a.row:hover {
		background: var(--hover);
	}
	.main {
		display: flex;
		flex-direction: column;
		gap: 2px;
		/* On a phone a wide chip goes under the text instead of squeezing it. */
		flex: 1 1 220px;
		min-width: 0;
	}
	.name {
		font-weight: 500;
		overflow-wrap: anywhere;
	}
	.summary {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
	}
	.sub {
		overflow-wrap: anywhere;
	}
	.due {
		color: var(--warning-text);
	}
	.find {
		display: flex;
		align-items: center;
		gap: var(--s3);
		flex-wrap: wrap;
	}
	.find > :global(.search) {
		flex: 1 1 240px;
		margin: 0;
	}
	.wait {
		display: flex;
		justify-content: center;
		padding: var(--s6);
	}
</style>
