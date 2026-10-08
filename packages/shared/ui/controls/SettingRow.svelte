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

<div class={cx("flex flex-wrap items-center gap-[14px] rounded-panel border px-[15px] py-[13px]", tone === "danger" ? "border-danger" : "border-line bg-surface")}>
	<div class="flex min-w-[200px] flex-1 flex-col gap-[3px]">
		<span class={cx("text-small font-medium", tone === "danger" && "text-danger-text")}>{label}</span>
		{#if description}<span class="text-small text-fg-muted">{description}</span>{/if}
	</div>
	{#if value !== undefined}<span class="rounded-control bg-bg px-[9px] py-[5px] font-mono text-small text-fg">{value}</span>{/if}
	{#if children}{@render children()}{/if}
</div>
