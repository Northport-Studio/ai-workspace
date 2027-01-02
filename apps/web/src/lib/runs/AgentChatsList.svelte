<script lang="ts">
	/*
	 * Runs › Chats' body: the scope's agent chats, those at work first with what they do right now, then the recent
	 * ones, each with its agent, who it runs for and what it is about. A row opens the chat. Stateless: `AgentChats`.
	 */
	import { timeAgo } from "@yard/shared";
	import type { AgentChatRow } from "@yard/shared/contract";
	import { AgentMark, agentMarkFor, agentName, Alert, Badge, EmptyState, GroupHead, Icon, SearchField, Segmented, Skeleton, Spinner } from "@yard/shared/ui";
	import { ATTACHED } from "#lib/chat/attached.svelte.ts";
	import { chatAbout, type AgentChats, type ChatsShow } from "./agent-chats.svelte.ts";

	interface Props {
		chats: AgentChats;
		href: (chat: AgentChatRow) => string;
		/** The page of what a chat is about. */
		aboutHref: (chat: AgentChatRow, about: ReturnType<typeof chatAbout>[number]) => string | undefined;
		/** A project's name, in the list of every project. */
		projectName?: (id: string) => string | null;
	}

	let { chats, href, aboutHref, projectName }: Props = $props();

	const busy = (c: AgentChatRow) => c.working || c.status === "awaiting_input";
	const groups = $derived(
		[
			{ id: "now", label: "Working now", rows: chats.shown.filter(busy) },
			{ id: "recent", label: "Recent", rows: chats.shown.filter((c) => !busy(c)) },
		].filter((g) => g.rows.length),
	);
	const SHOW = $derived([
		{ value: "all", label: "All" },
		{ value: "working", label: chats.working.length ? `Working ${chats.working.length}` : "Working" },
		{ value: "mine", label: "Mine" },
	]);
</script>

<div class="chats" data-agent-chats>
	<div class="bar">
		<Segmented size="sm" role="radio" label="Show" items={SHOW} value={chats.show} onchange={(v) => (chats.show = v as ChatsShow)} />
		<div class="find"><SearchField value={chats.query} onchange={(v) => (chats.query = v)} placeholder="Find a chat, task or person" /></div>
	</div>
	{#if chats.error}<Alert tone="danger" title="The chats could not be read">{chats.error}</Alert>{/if}
	{#if !chats.loaded}
		<div aria-busy="true"><Skeleton height={44} /><Skeleton height={44} /><Skeleton height={44} /></div>
	{:else if !groups.length && !chats.error}
		<EmptyState title={chats.rows.length ? "No chat matches" : "No agent chats yet"} icon="message-square">
			{chats.rows.length ? "Try other words, or show all of them." : "Ask an agent something, or start work on a task: every agent run shows here as a chat."}
		</EmptyState>
	{/if}
	{#each groups as g (g.id)}
		<GroupHead label={g.label} count={g.rows.length} />
		<ul>
			{#each g.rows as c (c.id)}
				<li class="p-row chat" data-agent-chat={c.id}>
					{#if c.provider}<AgentMark {...agentMarkFor(c.provider)} size="sm" />{:else}<Icon name="bot" class="p-i" />{/if}
					<div class="what">
						<a class="p-ell title" href={href(c)}>{c.title}</a>
						<div class="p-c3 p-sm p-ell">
							{#if c.working}{c.step ?? "Working"}{:else}{[c.provider ? agentName(c.provider) : null, c.model, c.mine ? "you" : c.owner?.name, projectName?.(c.projectId)].filter(Boolean).join(" · ")}{/if}
						</div>
					</div>
					<span class="about">
						{#each chatAbout(c).slice(0, 2) as a (a.kind + a.id)}<a class="p-chip" data-type={ATTACHED[a.kind].chip} href={aboutHref(c, a)} title={a.title}><Icon name={ATTACHED[a.kind].icon} size={12} /><span class="p-ell">{a.key ?? a.title}</span></a>{/each}
					</span>
					<span class="p-c3 when">
						{#if c.working}<Spinner size="sm" />{:else if c.status === "awaiting_input"}<Badge tone="warning">Needs you</Badge>{:else if c.status === "error"}<Badge tone="danger">Stopped</Badge>{:else}{timeAgo(c.lastActivityAt)}{/if}
					</span>
				</li>
			{/each}
		</ul>
	{/each}
</div>

<style>
	.chats {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		max-width: 1000px;
		padding: var(--s3);
	}
	.bar {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
	.find {
		flex: 1 1 200px;
		max-width: 320px;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.chat {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--s2);
		height: auto;
		min-height: 44px;
	}
	.what {
		flex: 1;
		min-width: 0;
	}
	.title {
		display: block;
		color: var(--text);
		text-decoration: none;
	}
	/* The whole row opens the chat; the chips stay links of their own. */
	.title::after {
		position: absolute;
		inset: 0;
		content: "";
	}
	.about {
		position: relative;
		display: flex;
		gap: var(--s1);
		max-width: 40%;
	}
	.when {
		flex: none;
		min-width: 64px;
		text-align: right;
	}
</style>
