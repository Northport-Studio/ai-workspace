<script lang="ts">
	import { goto } from "$app/navigation";
	import { Avatar, Icon, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";

	/** An org the person belongs to, for the org menu's list. */
	export interface OrgChoice {
		slug: string;
		name: string;
	}

	/**
	 * The sidebar's head (Pane's `.p-side-head`): the org's mark and name, opening the org menu (the person's orgs,
	 * New project…, Org settings, Invite people, Switch light or dark, Sign out), and the app's "New X" button (C).
	 * The menu's actions are the shell's commands (`run`), so a row and its key do the same.
	 */
	interface Props {
		name: string;
		slug: string;
		admin: boolean;
		/** The person's orgs; the current one is checked. One org (or none given) leaves the list out. */
		orgs?: OrgChoice[];
		/** The head's new button: "New item", "New doc"; unset hides it. */
		newLabel?: string;
		/** Runs a shell command (`compose`, `project.new`, `org.invite`, `theme.toggle`, `auth.signOut`). */
		run?: (id: string) => void;
		/** A command's key as this machine writes it. */
		keysOf?: (id: string) => string | undefined;
		/** Fold the sidebar (Mod+\). */
		onfold: () => void;
	}

	let { name, slug, admin, orgs = [], newLabel, run, keysOf = () => undefined, onfold }: Props = $props();

	// ui-state: the org menu is open
	let open = $state(false);
	// ui-state: the button the menu hangs off
	let button = $state<HTMLButtonElement | null>(null);

	const go = (href: string) => () => {
		open = false;
		void goto(href);
	};
	const command = (id: string) => () => {
		open = false;
		run?.(id);
	};
</script>

<div class="p-side-head">
	<button bind:this={button} type="button" class="p-ws" aria-haspopup="menu" aria-expanded={open} onclick={() => (open = !open)}>
		<Avatar {name} seed={slug} size={20} square class="sm p-orgmark" />
		<span class="name">{name}</span>
		<Icon name="chevrons-up-down" class="p-i" />
	</button>
	{#if newLabel && run}
		<button type="button" class="p-ib sm" aria-label={newLabel} data-tip={newLabel} data-tip-kbd="C" onclick={() => run("compose")}><Icon name="square-pen" class="p-i" /></button>
	{/if}
	<button type="button" class="p-ib sm" aria-label="Hide the sidebar" data-tip="Hide the sidebar" data-tip-kbd={keysOf("sidebar.toggle") ?? "⌘\\"} onclick={onfold}><Icon name="panel-left" class="p-i" /></button>
</div>
{#if open}
	<Menu anchor={button} label="Organization" onclose={() => (open = false)}>
		{#if orgs.length > 1}
			<div class="p-mhead" role="presentation">Orgs</div>
			{#each orgs as org (org.slug)}
				<MenuItem checked={org.slug === slug} hint={org.slug === slug ? org.slug : undefined} onselect={org.slug === slug ? () => {} : go(`/${org.slug}`)}>
					{#snippet leading()}<Avatar name={org.name} seed={org.slug} size={20} square class="sm p-orgmark" />{/snippet}
					{org.name}
				</MenuItem>
			{/each}
			<MenuDivider />
		{/if}
		{#if run}<MenuItem icon="plus" shortcut={keysOf("project.new")} onselect={command("project.new")}>New project…</MenuItem>{/if}
		<MenuItem icon="settings" shortcut={keysOf("go.settings")} onselect={go(`/${slug}/settings/general`)}>Org settings</MenuItem>
		{#if admin}<MenuItem icon="user-plus" onselect={go(`/${slug}/settings/members`)}>Invite people</MenuItem>{/if}
		<MenuItem icon="monitor" onselect={go(`/${slug}/settings/machines`)}>Machines</MenuItem>
		<MenuItem icon="arrow-right-left" onselect={go("/app")}>Switch organization</MenuItem>
		{#if run}
			<MenuDivider />
			<MenuItem icon="contrast" shortcut={keysOf("theme.toggle")} onselect={command("theme.toggle")}>Switch light or dark</MenuItem>
			<MenuItem icon="log-out" onselect={command("auth.signOut")}>Sign out</MenuItem>
		{/if}
	</Menu>
{/if}

<style>
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		min-width: 0;
	}
</style>
