<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		title: string;
		description?: string;
		/** Actions on the right, e.g. `New workspace`. */
		action?: Snippet;
		/** A smaller (h2) title, for headers inside a page. */
		compact?: boolean;
		/** A smaller still (h3) title, beside `icon`: a page of the library (Uploads). */
		small?: boolean;
		/** A tile with an icon before the title. */
		icon?: IconName;
		/**
		 * `bar`: the bar across the top of a full-height view (Files, Repositories): an h2 title over a small line that a
		 * phone leaves out, with the actions on the same row. In a narrow or short pane (`pane-compact:`) it is one line: the
		 * title cut short, its line left out, the actions beside it.
		 */
		variant?: "page" | "bar";
		/** The workspace's own pages set their title in bold. */
		bold?: boolean;
		/** The description as rich content (a count in it), instead of `description`. */
		lead?: Snippet;
		/** Set on the title and on the description, for tests and callers that look them up. */
		titleData?: Record<string, string>;
		leadData?: Record<string, string>;
		class?: string;
	}

	let { title, description, action, compact = false, small = false, icon, variant = "page", bold = false, lead, titleData = {}, leadData = {}, class: klass = "" }: Props = $props();

	const weight = $derived(bold ? "font-bold" : "font-semibold");
</script>

{#if variant === "bar"}
	<div class={cx("flex flex-none items-center gap-3 border-b border-line bg-bg px-6 py-4 max-sm:flex-wrap max-sm:gap-2 max-sm:px-4 max-sm:py-3 pane-compact:flex-nowrap! pane-compact:gap-2 pane-compact:px-3! pane-compact:py-1.5!", klass)} data-page-header="bar">
		<div class="flex min-w-0 flex-1 flex-col gap-0.5">
			<h1 class={cx("m-0 text-h2 pane-compact:truncate pane-compact:text-(length:--text-md)/(--lh)", weight)} {title} {...titleData}>{title}</h1>
			{#if lead}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:hidden pane-compact:hidden" {...leadData}>{@render lead()}</p>{:else if description}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:hidden pane-compact:hidden" {...leadData}>{description}</p>{/if}
		</div>
		{#if action}{@render action()}{/if}
	</div>
{:else}
	<div class={cx("flex justify-between", icon ? "items-start gap-3" : "flex-wrap items-center gap-4", klass)} data-page-header="page">
		{#if icon}<span class="grid size-9 flex-none place-items-center self-start rounded-(--r-2) border border-line bg-(--panel) text-(--text-2)"><Icon name={icon} size={16} /></span>{/if}
		<div class={cx("flex flex-1 flex-col gap-1", icon ? "min-w-0" : "min-w-[240px]")}>
			<h1 class={cx("m-0 text-fg", small ? "text-h3" : compact ? "text-h2" : "text-h1", weight)} {...titleData}>{title}</h1>
			{#if lead}<p class="m-0 max-w-[72ch] text-(length:--text-md)/(--lh) text-(--text-2)" {...leadData}>{@render lead()}</p>{:else if description}<p class="m-0 max-w-[72ch] text-(length:--text-md)/(--lh) text-(--text-2)" {...leadData}>{description}</p>{/if}
		</div>
		{#if action}<div class="flex flex-none flex-wrap items-center gap-2">{@render action()}</div>{/if}
	</div>
{/if}
