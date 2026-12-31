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
			<div class="settings-nav-head">
				<span class="p-main-title"><Icon name="settings" size="md" />Settings</span>
				{#if phone}<IconButton label="Close settings" variant="bare" onclick={onclose}><Icon name="x" /></IconButton>{/if}
			</div>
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
			<div class="p-main-head">
				{#if phone}
					<a class="p-btn ghost sm" href={listHref} data-settings-back><Icon name="chevron-left" />Settings</a>
				{:else}
					<nav class="p-crumbs" aria-label="Breadcrumb">
						<span>{orgName}</span>
						<Icon name="chevron-right" />
						<span>Settings</span>
						{#if section}<Icon name="chevron-right" /><span aria-current="page">{section.title}</span>{/if}
					</nav>
				{/if}
				<div class="p-main-actions">
					{#if unsaved}<UnsavedBar {...unsaved} />{/if}
					{#if onask}<button type="button" class="p-tbtn agent" data-settings-ask onclick={onask}><Icon name="bot" class="p-i" />{phone ? "Ask" : "Ask Claude"}{#if !phone}<span class="p-shortcut">⌘J</span>{/if}</button>{/if}
					{#if !phone}<IconButton label="Close settings" shortcut="Esc" variant="bare" onclick={onclose}><Icon name="x" /></IconButton>{/if}
				</div>
			</div>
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
</style>
