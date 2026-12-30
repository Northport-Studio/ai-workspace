<script lang="ts">
	/* One agent to another, in the chat: who from, who for, what it said and what it attached. */
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import AgentLogo from "../resource/AgentLogo.svelte";

	interface Person {
		provider: string;
		name: string;
	}

	interface Props {
		from: Person;
		to: Person;
		children: Snippet;
		/** The attachments' chips, under the text. */
		attachments?: Snippet;
		onmenu?: (anchor: HTMLElement) => void;
	}

	let { from, to, children, attachments, onmenu }: Props = $props();
</script>

<section class="overflow-hidden rounded-panel border border-line-strong" data-agent-message aria-label="{from.name} to {to.name}">
	<header class="flex min-w-0 items-center gap-2 border-b border-line-strong bg-surface-hover px-3 py-2 text-small">
		<AgentLogo provider={from.provider} size={18} /><span class="truncate font-medium text-fg">{from.name}</span>
		<span class="flex-none text-fg-muted">to</span>
		<AgentLogo provider={to.provider} size={18} /><span class="min-w-0 flex-1 truncate font-medium text-fg">{to.name}</span>
		{#if onmenu}<button type="button" aria-label="More" class="grid size-6 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-active hover:text-fg" onclick={(event) => onmenu(event.currentTarget)}><Icon name="ellipsis" size={14} /></button>{/if}
	</header>
	<div class="flex flex-col gap-2 px-3 py-2.5">
		{@render children()}
		{#if attachments}<div class="flex flex-wrap gap-1.5">{@render attachments()}</div>{/if}
	</div>
</section>
