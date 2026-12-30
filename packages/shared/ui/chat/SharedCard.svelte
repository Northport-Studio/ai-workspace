<script lang="ts">
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	/** Something shared into a conversation from elsewhere: "Shared from Inbox · Engine news digest", a line of it, Open. */
	interface Props {
		/** Where it came from ("Inbox", "Docs"). */
		from: string;
		title: string;
		/** A line or two of what it says. */
		summary?: string | null;
		icon?: IconName;
		href?: string | null;
	}

	let { from, title, summary = null, icon = "share-2", href = null }: Props = $props();
</script>

<svelte:element this={href ? "a" : "div"} class="p-card shared" href={href ?? undefined} data-shared-card>
	<span class="from p-c3"><Icon name={icon} size={12} />Shared from {from}</span>
	<b class="title">{title}</b>
	{#if summary}<span class="summary">{summary}</span>{/if}
</svelte:element>

<style>
	.shared {
		display: flex;
		flex-direction: column;
		gap: 2px;
		max-width: 420px;
		margin-top: 4px;
		padding: 8px 10px;
		border-left: 3px solid var(--accent);
		color: var(--text);
		text-decoration: none;
	}
	a.shared:hover {
		background: var(--hover);
	}
	.from {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: var(--text-sm);
	}
	.title {
		font-weight: 500;
	}
	.summary {
		color: var(--text-2);
		font-size: var(--text-sm);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
</style>
