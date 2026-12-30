<script lang="ts" module>
	export interface ProjectHeaderPerson {
		id: string;
		name: string;
	}
</script>

<script lang="ts">
	/*
	 * The head of a project's page, over its work (the chat is a column beside it): the title, "Project" and where it stands (an icon and a
	 * word), who else is here, then what moves it on (the caller's `actions`: Open app, the next step) and its menu. Below
	 * 900px a Chat button opens the chat over the work, with a dot while the agent waits for an answer.
	 */
	import type { Snippet } from "svelte";
	import type { StatusTone } from "../Status.svelte";
	import Avatar from "../Avatar.svelte";
	import Dot from "../Dot.svelte";
	import AgentLogo from "../resource/AgentLogo.svelte";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";

	interface Props {
		title: string;
		status: { label: string; tone: StatusTone; kind?: string; title?: string };
		people?: ProjectHeaderPerson[];
		/** The agents on it, by provider: one logo each, after where it stands. */
		agents?: string[];
		/** The chat opens over the work (below 900px): its button, whether it is open, and whether a question waits. */
		chat?: { open: boolean; waiting?: boolean; ontoggle: () => void };
		/** The title being renamed, in its place. */
		titleSlot?: Snippet;
		/** The title can be renamed: pressing it starts that. */
		onrename?: () => void;
		/** Open app, the next step: right of the status. */
		actions?: Snippet;
		menu?: Snippet;
		/** A sub-project's parents, top first: a breadcrumb over the title, each a link to its project. */
		parents?: { title: string; href: string }[];
	}

	let { title, status, people = [], agents = [], chat, titleSlot, onrename, actions, menu, parents = [] }: Props = $props();
</script>

<!--
	Out of room on a wide screen, the title gives up width first (it shrinks a hundred times faster), then the actions wrap.
	Under 1000px of its own width (a tablet, a phone, a narrow window, beside a wide chat) the title has a row of its own, written out, and what follows
	shares the row under it. In a narrow or short pane (`pane-compact:`, measured on the pane) it is one line: the title
	cut short, where it stands and the Chat button their icons, the next step and the menu; the rest steps aside.
-->
<!-- A sub-project's parents: a line of its own over the head, so the title keeps its room. -->
<div class="@container flex min-w-0 flex-none flex-col">
{#if parents.length}
	<nav class="flex min-w-0 flex-none items-center gap-1 bg-bg px-6 pt-2 text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:px-4 pane-compact:hidden" aria-label="Parent projects" data-project-parents>
		<Icon name="layers" size={14} class="flex-none" />
		{#each parents as parent, at (parent.href)}
			{#if at}<Icon name="chevron-right" size={14} class="flex-none" />{/if}
			<a class="min-w-0 truncate text-accent-text no-underline hover:underline" href={parent.href} data-project-parent-link>{parent.title}</a>
		{/each}
		<Icon name="chevron-right" size={14} class="flex-none" />
		<span class="min-w-0 truncate" aria-current="page">{title}</span>
	</nav>
{/if}
<header class="flex min-w-0 flex-none flex-wrap items-center gap-x-3 @min-[1000px]:flex-nowrap gap-y-2 border-b border-line bg-bg px-6 py-2.5 max-sm:gap-y-1 max-sm:px-4 pane-compact:flex-nowrap pane-compact:gap-x-2 pane-compact:px-3! pane-compact:py-1.5" data-project-header data-no-clip="project header">
	{#if titleSlot}{@render titleSlot()}{:else}
		<h1 class="m-0 min-w-0 max-w-full flex-[0_100_auto] truncate text-h2 font-bold text-fg @max-[1000px]:basis-full @min-[1000px]:min-w-40 pane-compact:min-w-12! pane-compact:flex-[1_1_0%]! pane-compact:text-(length:--text-md)/(--lh)" {title} data-project-title>
			{#if onrename}<button type="button" class="block max-w-full cursor-text truncate rounded-(--r-2) border-none bg-transparent p-0 text-left font-bold text-fg hover:underline hover:decoration-line-strong hover:underline-offset-2" aria-label="Rename {title}" data-tip="Rename" onclick={onrename}>{title}</button>{:else}{title}{/if}
		</h1>
	{/if}
	<div class="flex min-w-0 flex-[1_1_auto] flex-wrap items-center gap-2 pane-compact:flex-[0_1_auto] pane-compact:flex-nowrap">
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:hidden pane-compact:hidden">Project</span>
		<span class="flex min-w-0 text-(length:--text-sm)/(--lh) font-medium pane-compact:[&_[data-status]>span]:sr-only" title={status.title ?? status.label} data-status-pill={status.kind}><Status variant="plain" label={status.label} tone={status.tone} /></span>
		{#if agents.length}
			<span class="flex flex-none items-center gap-1 max-sm:hidden pane-compact:hidden" data-project-agents>
				{#each agents as provider (provider)}<AgentLogo {provider} size={20} />{/each}
			</span>
		{/if}
		{#if people.length}
			<span class="flex flex-none items-center -space-x-1 max-sm:hidden pane-compact:hidden" aria-label="Also here" data-project-faces>
				{#each people.slice(0, 4) as person (person.id)}<span data-tip={person.name}><Avatar name={person.name} size={24} /></span>{/each}
			</span>
		{/if}
		<span class="flex-1"></span>
		{#if chat}
			<span class="flex flex-none" data-project-chat-toggle={chat.open ? "open" : "closed"}>
				<Button variant="secondary" pressed={chat.open} label={chat.waiting ? "Chat, a question waits" : "Chat"} onclick={chat.ontoggle}><Icon name="message-square" size={16} /><span class="pane-compact:sr-only">Chat</span>{#if chat.waiting}<Dot tone="warn" />{/if}</Button>
			</span>
		{/if}
		{#if actions}{@render actions()}{/if}
		{#if menu}{@render menu()}{/if}
	</div>
</header>
</div>
