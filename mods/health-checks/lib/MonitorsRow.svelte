<script lang="ts">
	/*
	 * The toolbar row of the Monitors view and of everything under it. On the list it holds the page's own tools; on
	 * a page under it (a flow, a run, a cron monitor) it leads back to the list first.
	 */
	import type { Snippet } from "svelte";
	import { Icon } from "@yard/shared/ui";
	import ViewRow from "@yard/web/lib/workspace/ViewRow.svelte";
	import { sectionHref, type MonitorSection } from "@yard/web/lib/monitors/view.svelte.ts";

	interface Props {
		/** The workspace's address, `/<org>/w/<workspace>`. */
		base: string;
		/** With `back`: the section of the list the page belongs to, which the way back opens. */
		section?: MonitorSection;
		/** A page under the list: the row leads back to it. */
		back?: boolean;
		/** The page's own tools. */
		children?: Snippet;
		/** A phone's frame, as `ViewRow` takes it. */
		phone?: boolean;
	}

	let { base, section = "flows", back = false, children, phone = false }: Props = $props();
</script>

<ViewRow {phone}>
	<div class="flex min-w-0 flex-1 items-center gap-2" data-monitors-row>
		{#if back}
			<a href={sectionHref(base, section)} class="flex h-9 flex-none items-center gap-1.5 rounded-control px-2 text-small text-fg-muted no-underline hover:bg-surface-hover hover:text-fg" data-monitors-back>
				<Icon name="arrow-left" size={16} /><span class="max-sm:sr-only">Monitors</span>
			</a>
			<Icon name="chevron-right" size={14} class="flex-none text-fg-muted max-sm:hidden" />
		{/if}
		{#if children}{@render children()}{/if}
	</div>
</ViewRow>
