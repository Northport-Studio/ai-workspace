<script lang="ts">
	import { SidebarGroup, SidebarItem } from "@yard/shared/ui";
	import Nav, { type NavItem } from "./Nav.svelte";
	import OrgHead from "./OrgHead.svelte";
	import Pinned from "./Pinned.svelte";
	import SavedViews from "./SavedViews.svelte";
	import ScopePicker from "./ScopePicker.svelte";
	import { placeById, PLACES } from "./places.ts";
	import type { ShellState } from "./shell.svelte.ts";

	/**
	 * The shell's sidebar (plan F38, Pane's `.p-sidebar`): the org, the scope, the current app's views (the scope's
	 * places at Home), Saved views, the mods' `sidebar.section` slot and Pinned.
	 */
	interface Props {
		shell: ShellState;
		pathname: string;
		onclassic: () => void;
		/** Inline width (a resized sidebar); unset keeps Pane's. */
		style?: string;
	}

	let { shell, pathname, onclassic, style }: Props = $props();

	const app = $derived(shell.app ? placeById(shell.app) : undefined);
	const nav: NavItem[] = $derived.by(() => {
		if (!app || app.id === "home") {
			return PLACES.filter((p) => p.id !== "home" && !shell.frame.hiddenRail.includes(p.id)).map((p) => ({ id: p.id, label: p.label, icon: p.icon, href: shell.hrefOf(p.id), count: p.count ? shell.count(p.id) : undefined, strong: p.id === "inbox", current: false }));
		}
		const own = app.views?.some((v) => v.id === "") ? [] : [{ id: "", label: `All ${app.label.toLowerCase()}`, icon: app.icon, href: shell.hrefOf(app.id), count: app.count ? shell.count(app.id) : undefined, current: !shell.placeViews.some((v) => v.current && v.id) }];
		return [...own, ...shell.placeViews.map((v) => ({ ...v, icon: v.icon ?? app.icon, strong: app.id === "inbox" && v.id === "" }))];
	});
</script>

<aside class="p-sidebar" aria-label="Sidebar" {style}>
	<OrgHead name={shell.org?.name ?? ""} slug={shell.slug} admin={shell.org?.role === "owner" || shell.org?.role === "admin"} {onclassic} onfold={() => shell.frame.toggleSidebar()} />
	<ScopePicker current={shell.currentScope} scopes={shell.scopes} open={shell.pickerOpen} onopen={(open) => (shell.pickerOpen = open)} onpick={(scope) => shell.pickScope(scope)} />
	<div class="scroll">
		<Nav label={app && app.id !== "home" ? app.label : undefined} items={nav} />
		<SavedViews
			rows={shell.sidebarViews}
			canShare={!!shell.project}
			onstar={(view, starred) => void shell.patchView(view.id, { starred })}
			onrename={(view, name) => void shell.patchView(view.id, { name })}
			onduplicate={(view) => void shell.duplicateView(view)}
			onshare={(view) => void shell.shareView(view)}
			ondelete={(view) => void shell.deleteView(view.id)}
			onmove={(id, to) => void shell.moveView(id, to)}
		/>
		{#each shell.mods.sections as section (section.key)}
			<div class="contents" data-slot="sidebar.section" data-mod={section.mod}>
				<SidebarGroup label={section.label}>
					{#each section.rows as row (row.key)}
						<SidebarItem label={row.label} icon={row.icon} href={row.href} count={row.count || undefined} active={row.current} />
					{/each}
				</SidebarGroup>
			</div>
		{/each}
		<Pinned pins={shell.pinRows} current={pathname} href={`/${shell.slug}/pinned`} onunpin={(id) => void shell.pins.unpin(id)} onmove={(id, to) => void shell.pins.move(id, to)} />
	</div>
</aside>

<style>
	.scroll {
		flex: 1;
		min-height: 0;
		overflow: auto;
		display: flex;
		flex-direction: column;
		gap: 1px;
		margin: 0 calc(-1 * var(--s1));
		padding: 0 var(--s1);
	}
</style>
