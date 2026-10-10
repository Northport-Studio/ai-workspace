<script lang="ts">
	/*
	 * The toolbar row of the Monitors view and of everything under it: the workspace's view tabs, then either the
	 * section switcher (the list) or a way back to a section (a flow, a run, a cron monitor, an insight board), then
	 * the page's own tools. On a phone the switcher is a menu.
	 */
	import type { Snippet } from "svelte";
	import { goto } from "$app/navigation";
	import { Icon, Menu, MenuItem, ViewTabs } from "@yard/shared/ui";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import ViewRow from "#lib/workspace/ViewRow.svelte";
	import { workspaceTabs } from "#lib/workspace/views.svelte.ts";
	import { SECTIONS, sectionHref, type MonitorSection } from "./view.svelte.ts";

	interface Props {
		/** The workspace's address, `/<org>/w/<workspace>`. */
		base: string;
		/** The list's open section; with `back` the section the page belongs to. */
		section: MonitorSection;
		/** A page under the list: the row leads back to its section instead of switching. */
		back?: boolean;
		/** The page's own tools, after the switcher. */
		children?: Snippet;
	}

	let { base, section, back = false, children }: Props = $props();

	const session = useSession();
	const tabList = $derived(workspaceTabs(base, session.sheetId));
	const current = $derived(SECTIONS.find((s) => s.id === section) ?? SECTIONS[0]!);
	let menuAnchor = $state<HTMLElement | null>(null);
</script>

<ViewRow>
	{#snippet tabs()}<ViewTabs tabs={tabList} value="monitors" label="Workspace views" compact={viewport.phone} />{/snippet}
	<div class="flex min-w-0 flex-1 items-center gap-2" data-monitors-row>
		{#if back}
			<a href={sectionHref(base, section)} class="flex h-9 flex-none items-center gap-1.5 rounded-control px-2 text-small text-fg-muted no-underline hover:bg-surface-hover hover:text-fg" data-monitors-back>
				<Icon name="arrow-left" size={16} /><span class="max-sm:sr-only">{current.label}</span>
			</a>
		{:else if viewport.phone}
			<button type="button" class="flex h-9 flex-none items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 text-small font-medium text-fg hover:bg-surface-hover" aria-haspopup="menu" aria-expanded={!!menuAnchor} data-monitors-section-menu onclick={(e) => (menuAnchor = menuAnchor ? null : e.currentTarget)}>
				{current.label}<Icon name="chevron-down" size={16} class="text-fg-muted" />
			</button>
		{:else}
			<nav aria-label="Monitor sections" class="flex min-w-0 shrink gap-0.5 overflow-x-auto rounded-panel bg-bg-subtle p-0.5" data-monitors-sections>
				{#each SECTIONS as item (item.id)}
					<a
						href={sectionHref(base, item.id)}
						aria-current={item.id === section ? "page" : undefined}
						class={["flex h-8 flex-none items-center whitespace-nowrap rounded-control px-3 text-small no-underline transition-colors duration-150", item.id === section ? "bg-surface-active font-medium text-fg" : "text-fg-muted hover:bg-surface-hover hover:text-fg"]}
						data-monitors-section={item.id}>{item.label}</a
					>
				{/each}
			</nav>
		{/if}
		{#if children}{@render children()}{/if}
	</div>
</ViewRow>

{#if menuAnchor}
	<Menu anchor={menuAnchor} placement="bottom-start" width={220} label="Monitor sections" onclose={() => (menuAnchor = null)}>
		{#each SECTIONS as item (item.id)}
			<MenuItem checked={item.id === section} onselect={() => void goto(sectionHref(base, item.id))}><span data-monitors-section={item.id}>{item.label}</span></MenuItem>
		{/each}
	</Menu>
{/if}
