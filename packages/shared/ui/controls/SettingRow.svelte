<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		label: string;
		description?: string;
		/** Read-only value shown as a mono chip on the right. */
		value?: string;
		/** `danger` for destructive rows (Archive workspace). */
		tone?: "default" | "danger";
		/** Trailing control: a toggle, select or button. */
		children?: Snippet;
	}

	let { label, description, value, tone = "default", children }: Props = $props();
</script>

<div class={cx("flex flex-wrap items-center gap-3.5 rounded-panel border bg-surface px-4 py-3", tone === "danger" ? "border-danger" : "border-line")}>
	<div class="flex min-w-[200px] flex-1 flex-col gap-0.5">
		<span class={cx("text-body font-medium", tone === "danger" && "text-danger-text")}>{label}</span>
		{#if description}<span class="text-small text-fg-muted">{description}</span>{/if}
	</div>
	{#if value !== undefined}<span class="rounded-control bg-bg-subtle px-2 py-1 font-mono text-small text-fg">{value}</span>{/if}
	{#if children}{@render children()}{/if}
</div>
