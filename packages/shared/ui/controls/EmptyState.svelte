<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		title?: string;
		/** `page`: Pane's centred page-level empty (`.p-empty`, an icon tile, a large title). `sm`: a quiet note inside a panel. */
		size?: "sm" | "page";
		/** The icon tile over the title (page size). */
		icon?: IconName;
		/** Button or link under the hint. */
		action?: Snippet;
		class?: string;
		/** Set on it, for tests and callers that look it up. */
		data?: Record<string, string>;
		children: Snippet;
	}

	let { title, icon, action, size = "sm", class: klass = "", data = {}, children }: Props = $props();
</script>

{#if size === "page"}
	<div class={cx("p-empty", klass)} {...data}>
		{#if icon}<div class="p-empty-icon"><Icon name={icon} class="p-i" /></div>{/if}
		{#if title}<div class="p-empty-title">{title}</div>{/if}
		<div class="p-empty-text">{@render children()}</div>
		{#if action}<div class="p-empty-actions">{@render action()}</div>{/if}
	</div>
{:else}
	<div class={cx("y-empty-sm", klass)} {...data}>
		{#if icon}<Icon name={icon} class="p-i" />{/if}
		{#if title}<span class="y-empty-title">{title}</span>{/if}
		<span>{@render children()}</span>
		{#if action}<div class="y-empty-actions">{@render action()}</div>{/if}
	</div>
{/if}

<style>
	/* The quiet empty inside a panel: Pane's sunken well, secondary text. */
	.y-empty-sm {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 12px;
		border: 1px solid var(--line);
		border-radius: var(--r-3);
		background: var(--panel);
		color: var(--text-2);
		font-size: var(--text-md);
	}
	.y-empty-title {
		color: var(--text);
		font-weight: 500;
	}
	.y-empty-actions {
		display: flex;
		gap: 8px;
		padding-top: 4px;
	}
</style>
