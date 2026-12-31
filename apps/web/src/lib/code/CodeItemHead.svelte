<script lang="ts">
	/*
	 * The slim header over the Code app opened for an item (`?item=`, round 3's `.p-ce-item`): where it is (org,
	 * project, Items, the item, the worktree), the item's key and title, the agent working in its worktrees with how far
	 * it is (Pause stops its turn), and Back to item. Stateless.
	 */
	import { AgentMark, agentMarkFor, Breadcrumbs, Button, Icon, IconButton, Progress } from "@yard/shared/ui";
	import type { Presence } from "./item-code.svelte.ts";

	interface Props {
		crumbs: { label: string; href?: string }[];
		itemKey: string;
		title: string;
		presence: Presence | null;
		pausing?: boolean;
		onpause?: () => void;
		backHref: string;
	}

	let { crumbs, itemKey, title, presence, pausing = false, onpause, backHref }: Props = $props();
</script>

<header class="p-ce-item" data-code-item-head>
	<div class="p-ce-item-main">
		<Breadcrumbs items={crumbs} label="Location" />
		<div class="p-ce-item-title"><Icon name="circle-dot" class="p-i" /><span class="p-mono p-c3">{itemKey}</span><span class="p-ce-item-name">{title}</span></div>
	</div>
	{#if presence}
		<div class="p-ce-agent" title="{presence.who} is working in this item's worktrees" data-code-presence>
			{#if presence.provider}<AgentMark {...agentMarkFor(presence.provider)} size="sm" />{:else}<Icon name="bot" class="p-i" />{/if}
			<span class="doing"><b>{presence.who}</b> {presence.doing}{#if presence.where}&nbsp;· {presence.where}{/if}</span>
			{#if presence.percent !== null}<Progress value={presence.percent} label="{presence.who}'s progress" />{/if}
		</div>
		{#if presence.pausable && onpause}
			<IconButton label="Pause {presence.who}" disabled={pausing} onclick={onpause} data-code-pause><Icon name="pause" size={14} /></IconButton>
		{/if}
	{/if}
	<Button size="sm" icon="arrow-left" href={backHref} data-code-back>Back to item</Button>
</header>

<style>
	.doing {
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 32ch;
	}
	@media (max-width: 767px) {
		.p-ce-item {
			flex-wrap: wrap;
		}
		.p-ce-agent {
			order: 3;
			flex: 1 1 100%;
		}
	}
</style>
