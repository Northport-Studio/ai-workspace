<script lang="ts">
	import { Icon, SidebarGroup, SidebarItem } from "@yard/shared/ui";
	import Nav, { type NavItem } from "./Nav.svelte";
	import OrgHead from "./OrgHead.svelte";
	import Pinned from "./Pinned.svelte";
	import SavedViews from "./SavedViews.svelte";
	import ScopePicker from "./ScopePicker.svelte";
	import { getChromeSlots, type SidebarRow } from "./panel/slots.svelte.ts";
	import { homePlaces, placeById } from "./places.ts";
	import type { ShellState } from "./shell.svelte.ts";

	/**
	 * The shell's sidebar (plan F38, Pane's `.p-sidebar`): the org and the app's New button, the scope, "Search <scope>
	 * <app>" (⌘K), the current app's views (the scope's places at Home), at All projects the app by project, Saved
	 * views, the page's own sections (`pageChrome`), the mods' `sidebar.section` slot, Pinned, and at the foot the
	 * page's rows, the settings of the scope and the machines online.
	 */
	interface Props {
		shell: ShellState;
		pathname: string;
		/** Inline width (a resized sidebar); unset keeps Pane's. */
		style?: string;
		/** Runs a shell command (the head's New, the org menu's rows, the search field). */
		run?: (id: string) => void;
		/** A command's key as this machine writes it. */
		keysOf?: (id: string) => string | undefined;
	}

	let { shell, pathname, style, run, keysOf = () => undefined }: Props = $props();

	const chrome = getChromeSlots();
	const app = $derived(shell.app ? placeById(shell.app) : undefined);
	const inApp = $derived(!!app && app.id !== "home");
	const admin = $derived(shell.org?.role === "owner" || shell.org?.role === "admin");
	const scopeName = $derived(shell.currentScope.name);

	const places = (current: string | null): NavItem[] =>
		homePlaces(shell.frame.hiddenRail, shell.frame.featuresOff).map((p) => ({ id: p.id, label: p.label, icon: p.icon, href: shell.hrefOf(p.id), count: p.count ? shell.count(p.id) : undefined, strong: p.id === "inbox", current: p.id === current }));
	const nav: NavItem[] = $derived.by(() => {
		if (!app || app.id === "home") return places(null);
		// An app with one list and no views: the project's places with their names, this one marked, not a single row.
		if (!shell.placeViews.length && app.level === "scope") return places(app.id);
		const own = app.views?.some((v) => v.id === "") ? [] : [{ id: "", label: `All ${app.label.toLowerCase()}`, icon: app.icon, href: shell.hrefOf(app.id), count: app.count ? shell.count(app.id) : undefined, current: !shell.placeViews.some((v) => v.current && v.id) }];
		return [...own, ...shell.placeViews.map((v) => ({ ...v, icon: v.icon ?? app.icon, strong: app.id === "inbox" && v.id === "" }))];
	});

	/** The head's New: what `compose` makes in this app (`shell-commands.ts` `newHereHref`). */
	const newLabel = $derived(app?.id === "docs" ? "New doc" : app?.id === "automations" ? "New automation" : "New item");
	const navLabel = $derived(inApp && app && shell.placeViews.length ? (shell.project ? `${app.label} in ${scopeName}` : app.label) : undefined);
	const searchLabel = $derived(inApp && app ? `Search ${scopeName} ${app.label.toLowerCase()}` : `Search ${scopeName}`);

	// At All projects, an app of the projects (level "scope") is shown by project: each opens the app in that project.
	const byProject = $derived(inApp && app?.level === "scope" && !shell.project ? shell.scopes.filter((s) => s.hue !== null || s.key) : []);
	const byProjectRows = $derived(byProject.filter((s) => s.scope !== shell.currentScope.scope && s.key));

	const foot: SidebarRow[] = $derived.by(() => {
		const project = shell.project;
		const rows: SidebarRow[] = [...(chrome?.foot ?? [])];
		// The settings' own list is the sidebar there: no row to where you are.
		if (shell.app === "settings") return rows;
		if (project) rows.push({ key: "project-settings", label: `${project.name} project settings`, icon: "settings", href: `/${shell.slug}/${project.key}/settings/general` });
		else rows.push({ key: "org-settings", label: "Org settings", icon: "settings", href: `/${shell.slug}/settings/general` });
		return rows;
	});
</script>

{#snippet row(r: SidebarRow)}
	<SidebarItem label={r.label} icon={r.icon} href={r.href} onpress={r.onpress} count={r.count || undefined} active={r.current} status={r.status} dot={r.hue ? (r.hue as 1) : undefined} />
{/snippet}

<aside class="p-sidebar" aria-label="Sidebar" {style}>
	<OrgHead name={shell.org?.name ?? ""} slug={shell.slug} {admin} orgs={[...shell.orgs]} newLabel={run ? newLabel : undefined} {run} {keysOf} onfold={() => shell.frame.toggleSidebar()} />
	<ScopePicker
		current={shell.currentScope}
		scopes={shell.scopes}
		open={shell.pickerOpen}
		orgName={shell.org?.name}
		allKeys={keysOf("scope.all")}
		pickerKeys={keysOf("palette.projects")}
		onopen={(open) => (shell.pickerOpen = open)}
		onpick={(scope) => shell.pickScope(scope)}
		onnew={run
			? () => {
					shell.pickerOpen = false;
					run("project.new");
				}
			: undefined}
	/>
	<!-- Chat and Settings search their own list in this place; Ctrl K still searches everything. -->
	{#if run && !((shell.app === "chat" || shell.app === "settings") && chrome?.side)}
		<button type="button" class="p-search sm side-search" aria-label={searchLabel} aria-keyshortcuts="Meta+K" onclick={() => run("palette.search")}>
			<Icon name="search" class="p-i" />
			<span class="side-search-text">Search</span>
			{#if keysOf("palette.search")}<kbd class="p-kbd">{keysOf("palette.search")}</kbd>{/if}
		</button>
	{/if}
	<div class="scroll">
		{#if chrome?.side}
			<div class="contents" data-slot="page.side">{@render chrome.side()}</div>
		{:else}
			<Nav label={navLabel} items={nav} />
		{/if}
		{#if byProjectRows.length && !chrome?.side}
			<SidebarGroup label="By project">
				{#each byProjectRows as choice (choice.scope)}
					<SidebarItem label={choice.name} href={app ? shell.hrefOf(app.id, choice.scope) : undefined} dot={choice.hue ? (choice.hue as 1) : undefined} icon={choice.hue ? undefined : "box"} />
				{/each}
			</SidebarGroup>
		{/if}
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
		{#each chrome?.sections ?? [] as section (section.key)}
			<div class="contents" data-slot="page.section">
				<SidebarGroup label={section.label}>
					{#each section.rows as r (r.key)}{@render row(r)}{/each}
				</SidebarGroup>
			</div>
		{/each}
		{#each shell.mods.sections as section (section.key)}
			<div class="contents" data-slot="sidebar.section" data-mod={section.mod}>
				<SidebarGroup label={section.label}>
					{#each section.rows as row (row.key)}
						<SidebarItem label={row.label} icon={row.icon} href={row.href} count={row.count || undefined} active={row.current} />
					{/each}
				</SidebarGroup>
			</div>
		{/each}
		{#if shell.pinRows.length}<Pinned pins={shell.pinRows} current={pathname} href={`/${shell.slug}/pinned`} onunpin={(id) => void shell.pins.unpin(id)} onmove={(id, to) => void shell.pins.move(id, to)} />{/if}
		<div class="p-side-foot">
			{#each foot as r (r.key)}{@render row(r)}{/each}
		</div>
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
	.side-search {
		margin: 0 2px var(--s2);
		width: auto;
		color: var(--text-3);
		text-align: left;
		cursor: text;
	}
	.side-search-text {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
