<script lang="ts" module>
	export interface ProjectHeaderPerson {
		id: string;
		name: string;
	}
</script>

<script lang="ts">
	/*
	 * The head of a project's chat: its title and status, how many things are attached, the agents on it, and the faces
	 * of whoever else is here. With the work put away it also has Show the work; beside it, the way to put it away.
	 */
	import type { Snippet } from "svelte";
	import type { StatusTone } from "../Status.svelte";
	import Avatar from "../Avatar.svelte";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import AgentLogo from "../resource/AgentLogo.svelte";
	import Status from "../Status.svelte";

	interface Props {
		title: string;
		status: { label: string; tone: StatusTone; kind?: string; title?: string };
		attached: number;
		agents: string[];
		people?: ProjectHeaderPerson[];
		/** The work beside the chat is put away: Show the work brings it back. */
		big?: boolean;
		phone?: boolean;
		ontoggle?: () => void;
		onattached?: () => void;
		/** The title being renamed, in its place. */
		titleSlot?: Snippet;
		/** The title can be renamed: pressing it starts that. */
		onrename?: () => void;
		menu?: Snippet;
	}

	let { title, status, attached, agents, people = [], big = false, phone = false, ontoggle, onattached, titleSlot, onrename, menu }: Props = $props();
</script>

<header class="flex min-h-[64px] min-w-0 flex-none items-center gap-2 border-b border-line bg-bg py-2 pl-5 pr-3 max-sm:pl-4" data-project-header data-no-clip="project header">
	<div class="flex min-w-0 flex-1 flex-col gap-0.5">
		{#if titleSlot}{@render titleSlot()}{:else}<h1 class="m-0 min-w-0 truncate text-body font-bold text-fg" {title} data-project-title>{#if onrename}<button type="button" class="block max-w-full cursor-text truncate rounded-control border-none bg-transparent p-0 text-left font-bold text-fg hover:underline hover:decoration-line-strong hover:underline-offset-2" aria-label="Rename {title}" title="Rename" onclick={onrename}>{title}</button>{:else}{title}{/if}</h1>{/if}
		<span class="flex min-w-0 text-small" title={status.title} data-status-pill={status.kind}><Status variant="plain" label={status.label} tone={status.tone} /></span>
	</div>
	<button type="button" class="flex h-8 flex-none items-center gap-1 rounded-control border border-line bg-surface px-2 text-small font-medium text-fg hover:bg-surface-hover max-sm:h-11" aria-label="{attached} in context" title="What the project has in its context" data-project-attached-count={attached} onclick={() => onattached?.()}><Icon name="paperclip" size={14} />{attached}</button>
	{#if agents.length}
		<span class="flex flex-none items-center gap-1" data-project-agents>
			{#each agents as provider (provider)}<AgentLogo {provider} size={20} />{/each}
		</span>
	{/if}
	{#if people.length}
		<span class="flex flex-none items-center -space-x-1 max-sm:hidden" aria-label="Also here" data-project-faces>
			{#each people.slice(0, 4) as person (person.id)}<span title={person.name}><Avatar name={person.name} size={24} /></span>{/each}
		</span>
	{/if}
	{#if ontoggle && !phone}
		{#if big}
			<span class="flex flex-none" data-show-work><Button variant="secondary" size="sm" onclick={ontoggle}><Icon name="panel-left" size={16} />Show the work</Button></span>
		{:else}
			<span class="flex flex-none" data-hide-work><IconButton label="Big chat: put the work away" size={32} onclick={ontoggle}><Icon name="panel-left" size={16} /></IconButton></span>
		{/if}
	{/if}
	{#if menu}{@render menu()}{/if}
</header>
