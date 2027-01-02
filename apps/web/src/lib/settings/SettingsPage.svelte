<script lang="ts">
	/*
	 * The settings page's frame (plan O §2.4, O9; Pane settings.html): the open section, whose head carries the crumbs,
	 * the unsaved count with Discard and Save, and Close settings. The list of sections is the shell's sidebar
	 * (`SettingsSide`); on a phone it is this page's first screen, and a section opens over it with a back crumb.
	 * Stateless: the route hands in the list, the section and what each control does.
	 */
	import type { Snippet } from "svelte";
	import { Icon, IconButton, UnsavedBar } from "@yard/shared/ui";

	interface Unsaved {
		count: number;
		canSave: boolean;
		reason?: string;
		saving?: boolean;
		failure?: string | null;
		ondiscard: () => void;
		onsave: () => void;
	}

	interface Props {
		orgName: string;
		/** The list of sections, for a phone's first screen. */
		side: Snippet;
		/** The open section; null on the phone's list screen. */
		section: { id: string; title: string; level: string } | null;
		/** The section whose content is on screen: the one before, until the open one is ready. For tests and captures. */
		shown: { id: string; level: string } | null;
		/** The phone layout: the list, or one section pushed over it. */
		phone: boolean;
		unsaved?: Unsaved | null;
		onclose: () => void;
		children?: Snippet;
	}

	let { orgName, side, section, shown, phone, unsaved = null, onclose, children }: Props = $props();
</script>

<div class="settings" data-page="settings" data-section={shown?.id} data-section-level={shown?.level}>
	{#if phone && !section}
		<div class="settings-list">{@render side()}</div>
	{:else}
		<section class="settings-main" aria-label={section?.title ?? "Settings"}>
			<!--
				A phone has one header, the top bar (its Back goes to this list, its Ask is the page's): the section's own
				head is drawn only to hold unsaved changes' Discard and Save.
			-->
			{#if !phone}
				<div class="p-main-head">
					<nav class="p-crumbs" aria-label="Breadcrumb">
						<span>{orgName}</span>
						<Icon name="chevron-right" />
						<span>Settings</span>
						{#if section}<Icon name="chevron-right" /><span aria-current="page">{section.title}</span>{/if}
					</nav>
					<div class="p-main-actions">
						{#if unsaved}<UnsavedBar {...unsaved} />{/if}
						<IconButton label="Close settings" shortcut="Esc" variant="bare" onclick={onclose}><Icon name="x" /></IconButton>
					</div>
				</div>
			{:else if unsaved && (unsaved.count > 0 || unsaved.failure)}
				<div class="p-main-head phone-unsaved" data-settings-unsaved><UnsavedBar {...unsaved} /></div>
			{/if}
			<div class="p-main-body">
				<div class="p-settings" aria-busy={section && section.id !== shown?.id ? "true" : undefined}>
					{@render children?.()}
				</div>
			</div>
		</section>
	{/if}
</div>

<style>
	.settings {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		flex: 1;
		min-height: 0;
		min-width: 0;
		height: 100%;
	}
	.settings-list {
		min-height: 0;
		overflow: auto;
		padding: 0 var(--s2) var(--s4);
	}
	.settings-main {
		display: flex;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
	}
	.settings-main .p-settings {
		max-width: 820px;
	}
	/* A section's own column is the page's: every section starts at the same edge, and is as wide. */
	.settings-main :global(.p-settings .p-settings) {
		padding: 0;
	}
	/*
	 * A narrow section (a phone, a narrow window or pane): measured on the section, not the viewport. Groups stack, a
	 * group's head wraps under its title instead of squeezing beside it, two-column layouts become one, and tables read
	 * as lists: a row is a block whose cells flow one after another, the first on a line of its own.
	 */
	.settings-main {
		container: settings-main / inline-size;
	}
	.phone-unsaved {
		justify-content: flex-end;
	}
	@container settings-main (max-width: 600px) {
		.settings-main :global(.p-settings) {
			padding: var(--s3) var(--s3) var(--s6);
			gap: var(--s4);
		}
		.settings-main :global(.p-setgroup-head) {
			flex-wrap: wrap;
			align-items: center;
			row-gap: 2px;
		}
		.settings-main :global(.p-setgroup-head > .p-c3) {
			flex: 1 1 100%;
			order: 2;
		}
		.settings-main :global(.p-setgroup-head > h2) {
			flex: 1 1 auto;
			min-width: 0;
		}
		.settings-main :global(.p-table:not([data-keep-table])) {
			display: block;
			width: 100%;
		}
		.settings-main :global(.p-table:not([data-keep-table]) thead) {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
		.settings-main :global(.p-table:not([data-keep-table]) tbody) {
			display: block;
		}
		.settings-main :global(.p-table:not([data-keep-table]) tr) {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: 2px var(--s2);
			padding: var(--s2) var(--s1);
			border-bottom: 1px solid var(--line);
		}
		.settings-main :global(.p-table:not([data-keep-table]) td) {
			display: block;
			height: auto;
			min-width: 0;
			padding: 0;
			border: 0;
			white-space: normal;
		}
		/* The first cell (what the row is) and the last (its ⋯) share the first line; the rest follow under them. */
		.settings-main :global(.p-table:not([data-keep-table]) td:first-child) {
			flex: 1 1 calc(100% - 64px);
		}
		.settings-main :global(.p-table:not([data-keep-table]) td:not(:first-child)) {
			order: 2;
		}
		.settings-main :global(.p-table:not([data-keep-table]) td:last-child:not(:first-child)) {
			flex: none;
			order: 1;
		}
		.settings-main :global(.p-table:not([data-keep-table]) td:empty) {
			display: none;
		}
	}
</style>
