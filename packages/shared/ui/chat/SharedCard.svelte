<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	/**
	 * Something shared into a conversation from elsewhere (Pane's `.p-embed.inbox`): "Shared from Inbox · Engine news
	 * digest · 07:00", its title, a line or two of it, and its actions (Open source, Make an issue).
	 */
	interface Props {
		/** Where it came from ("Inbox", "Docs"). */
		from: string;
		title: string;
		/** A line or two of what it says. */
		summary?: string | null;
		/** Who or what sent it there ("Engine news digest"). */
		source?: string | null;
		/** When it came ("07:00"). */
		time?: string | null;
		icon?: IconName;
		/** The title opens it. */
		href?: string | null;
		/** Buttons under the summary. */
		actions?: Snippet;
	}

	let { from, title, summary = null, source = null, time = null, icon = "inbox", href = null, actions }: Props = $props();
</script>

<div class="p-embed inbox" data-shared-card>
	<div class="p-embed-head">
		<Icon name={icon} class="p-i" />Shared from {from}
		{#if source}<span>·</span><span class="p-ell p-c2">{source}</span>{/if}
		{#if time}<span>·</span><span class="p-num">{time}</span>{/if}
	</div>
	<div class="p-embed-title">
		{#if href}<a class="p-ell title" {href}>{title}</a>{:else}<span class="p-ell">{title}</span>{/if}
	</div>
	{#if summary}<div class="p-sm p-c2 summary">{summary}</div>{/if}
	{#if actions}<div class="p-hstack">{@render actions()}</div>{/if}
</div>

<style>
	.title {
		color: inherit;
		text-decoration: none;
	}
	.title:hover {
		text-decoration: underline;
	}
	.summary {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
</style>
