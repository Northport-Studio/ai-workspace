<script lang="ts">
	/*
	 * The settings page's frame (plan O §2.4, O9; Pane settings.html): the settings nav (Find a setting, then You, Org
	 * and Project) beside the open section, whose head carries the crumbs, the unsaved count with Discard and Save, and
	 * Close settings. On a phone it is a push screen: the nav is the list, a section opens over it with a back crumb.
	 * Stateless: the route hands in the groups, the section and what each control does.
	 */
	import type { Snippet } from "svelte";
	import { Icon, IconButton, Select, SettingsNav, UnsavedBar, type SelectOption, type SettingsNavGroup } from "@yard/shared/ui";
	import type { IconName } from "@yard/shared/ui/icons.ts";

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
		groups: SettingsNavGroup[];
		/** The nav id of the open section (`org:general`, `project:repos`). */
		current?: string;
		query: string;
		onquery: (value: string) => void;
		/** Enter in Find: open the first match. */
		onfind: (value: string) => void;
		/** The open section's title and icon; null on the phone's list screen. */
		section: { title: string; icon: IconName; level: string } | null;
		/** The phone layout: the list, or one section pushed over it. */
		phone: boolean;
		/** The phone's back crumb: the list. */
		listHref: string;
		/** The project the Project group is about, and the others to switch to. */
		project?: { value: string; options: SelectOption[]; onchange: (key: string) => void } | null;
		unsaved?: Unsaved | null;
		onclose: () => void;
		/** Ask Claude about this page (⌘J): the right panel's Ask tab. Absent, the head has no Ask button. */
		onask?: (() => void) | null;
		/** Find has words and nothing answers them. */
		nothingFound?: boolean;
		children?: Snippet;
	}

	let { orgName, groups, current, query, onquery, onfind, section, phone, listHref, project = null, unsaved = null, onclose, onask = null, nothingFound = false, children }: Props = $props();

	// The open section's id (`general`, `repos`) and level, for the capture tooling and tests.
	const sectionId = $derived(current ? current.slice(current.indexOf(":") + 1) : undefined);
	const sectionLevel = $derived(current ? current.slice(0, current.indexOf(":")) : undefined);

	const showNav = $derived(!phone || !section);
	const showSection = $derived(!phone || !!section);
</script>

<div class={["settings", phone && "is-phone"]} data-page="settings" data-section={section ? sectionId : undefined} data-section-level={section ? sectionLevel : undefined}>
	{#if showNav}
		<aside class="settings-nav" aria-label="Settings sections">
			<!-- A phone's top bar already says Settings: one header, not two. -->
			{#if !phone}
				<div class="settings-nav-head">
					<span class="p-main-title"><Icon name="settings" size="md" />Settings</span>
				</div>
			{/if}
			<SettingsNav {groups} {current} {query} {onquery} {onfind} />
			{#if nothingFound}<p class="p-c3 p-sm settings-none" data-settings-none>No setting matches “{query}”.</p>{/if}
			{#if project && project.options.length > 1}
				<div class="settings-project">
					<Select size="sm" label="Project settings for" value={project.value} options={project.options} onchange={project.onchange} full />
				</div>
			{/if}
		</aside>
	{/if}

	{#if showSection}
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
						{#if onask}<button type="button" class="p-tbtn agent" data-settings-ask onclick={onask}><Icon name="bot" class="p-i" />Ask Claude<span class="p-shortcut">⌘J</span></button>{/if}
						<IconButton label="Close settings" shortcut="Esc" variant="bare" onclick={onclose}><Icon name="x" /></IconButton>
					</div>
				</div>
			{:else if unsaved}
				<div class="p-main-head phone-unsaved" data-settings-unsaved><UnsavedBar {...unsaved} /></div>
			{/if}
			<div class="p-main-body">
				<div class="p-settings">
					{@render children?.()}
				</div>
			</div>
		</section>
	{/if}
</div>

<style>
	.settings {
		display: grid;
		grid-template-columns: 248px minmax(0, 1fr);
		flex: 1;
		min-height: 0;
		min-width: 0;
		height: 100%;
	}
	.settings.is-phone {
		grid-template-columns: minmax(0, 1fr);
	}
	.settings-nav {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		min-height: 0;
		overflow: auto;
		padding: 0 var(--s2) var(--s4);
		border-right: 1px solid var(--line);
		background: var(--panel);
	}
	.is-phone .settings-nav {
		border-right: 0;
	}
	.settings-nav-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: 44px;
		padding: 0 var(--s1);
		flex: none;
	}
	.settings-nav-head .p-main-title {
		display: inline-flex;
		align-items: center;
		gap: var(--s1);
	}
	.settings-none {
		margin: var(--s2) var(--s2) 0;
	}
	.settings-project {
		margin-top: var(--s2);
		padding: 0 var(--s1);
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
		.settings-main :global(.p-settings .p-settings) {
			padding: 0;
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
