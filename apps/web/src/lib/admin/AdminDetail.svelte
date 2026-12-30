<script lang="ts">
	/*
	 * The row detail beside an admin table (Organizations, People, Computers): a card with the row's name, a close
	 * button and its Inspector. Beside the table from 900px, under it (the phone's list and detail) below.
	 */
	import type { Snippet } from "svelte";
	import { Icon } from "@yard/shared/ui";

	interface Props {
		title: string;
		/** Under the title: "Admin", "Online". */
		meta?: Snippet;
		/** Buttons under the inspector. */
		actions?: Snippet;
		onclose: () => void;
		children: Snippet;
		[attr: `data-${string}`]: unknown;
	}

	let { title, meta, actions, onclose, children, ...rest }: Props = $props();
</script>

<aside class="p-card admin-detail" aria-label="{title} details" {...rest}>
	<div class="head">
		<div class="titles">
			<span class="title" {title}>{title}</span>
			{#if meta}<span class="meta">{@render meta()}</span>{/if}
		</div>
		<button type="button" class="p-ib sm" aria-label="Close the details" onclick={onclose}><Icon name="x" class="p-i" /></button>
	</div>
	{@render children()}
	{#if actions}<div class="actions">{@render actions()}</div>{/if}
</aside>

<style>
	.admin-detail {
		position: sticky;
		top: 0;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--s2);
		padding: var(--s3);
		border-bottom: 1px solid var(--line);
	}
	.titles {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		min-width: 0;
	}
	.title {
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s1);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
		padding: var(--s3);
		border-top: 1px solid var(--line);
	}
</style>
