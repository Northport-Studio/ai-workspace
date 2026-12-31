<script lang="ts">
	import { Icon, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import { ALL } from "./places.ts";
	import type { ScopeChoice } from "./shell.svelte.ts";

	/**
	 * The scope under the org (Pane's `.p-side-scope`): All projects or one project, by its colour, name and key.
	 * Choosing one keeps the app (Items stays Items). Its menu (Pane's `.p-scope-menu`): a "Find a project" filter,
	 * All projects (⌘0), the org's projects under their heading, and New project….
	 */
	interface Props {
		current: ScopeChoice;
		scopes: ScopeChoice[];
		open: boolean;
		/** The org's name, for the projects' heading. */
		orgName?: string;
		/** Shortcuts as this machine writes them: All projects (⌘0) and the picker itself (⌘P). */
		allKeys?: string;
		pickerKeys?: string;
		onopen: (open: boolean) => void;
		onpick: (scope: string) => void;
		/** New project…; unset hides the row. */
		onnew?: () => void;
	}

	let { current, scopes, open, orgName = "", allKeys, pickerKeys, onopen, onpick, onnew }: Props = $props();

	// ui-state: the button the menu hangs off
	let button = $state<HTMLButtonElement | null>(null);
	// ui-state: the "Find a project" filter's text
	let query = $state("");

	const all = $derived(scopes.find((s) => s.scope === ALL));
	const projects = $derived.by(() => {
		const q = query.trim().toLowerCase();
		const list = scopes.filter((s) => s.scope !== ALL);
		return q ? list.filter((s) => s.name.toLowerCase().includes(q) || s.key.toLowerCase().includes(q)) : list;
	});

	function toggle() {
		query = "";
		onopen(!open);
	}

	/** The filter has the keyboard once the menu is up (the menu focuses its checked row first). */
	function focusLater(input: HTMLInputElement) {
		const timer = setTimeout(() => input.focus());
		return () => clearTimeout(timer);
	}

	function keydown(event: KeyboardEvent) {
		const menu = (event.currentTarget as HTMLElement).closest('[role="menu"]');
		if (event.key === "ArrowDown") {
			event.preventDefault();
			menu?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
		} else if (event.key === "Enter" && projects[0]) {
			event.preventDefault();
			onpick(projects[0].scope);
		} else if (event.key === "Escape") {
			event.preventDefault();
			if (query) query = "";
			else onopen(false);
		}
	}
</script>

{#snippet dot(choice: ScopeChoice)}
	<span class={["p-pdot", choice.hue === null ? "all" : `p-hue${choice.hue}`]} aria-hidden="true"></span>
{/snippet}

<div class="p-side-scope">
	<button bind:this={button} type="button" class="p-scope" aria-haspopup="menu" aria-expanded={open} aria-label="Scope: {current.name}" data-tip="Project scope, kept across apps" data-tip-kbd={pickerKeys} onclick={toggle}>
		{@render dot(current)}
		<span class="p-scope-name">{current.name}</span>
		{#if current.key}<span class="p-scope-key">{current.key}</span>{/if}
		<Icon name="chevrons-up-down" class="p-i" />
	</button>
</div>
{#if open}
	<Menu anchor={button} label="Scope" class="p-scope-menu" onclose={() => onopen(false)}>
		<div class="p-search sm p-menu-search">
			<Icon name="search" size="sm" class="p-i" />
			<input {@attach focusLater} type="search" placeholder="Find a project" aria-label="Find a project" bind:value={query} onkeydown={keydown} />
		</div>
		{#if all && !query}
			<MenuItem checked={current.scope === ALL} shortcut={allKeys} onselect={() => onpick(ALL)}>
				{#snippet leading()}{@render dot(all)}{/snippet}
				{all.name}
			</MenuItem>
			<MenuDivider />
		{/if}
		<div class="p-mhead" role="presentation">{orgName ? `Projects in ${orgName}` : "Projects"}</div>
		{#each projects as choice (choice.scope)}
			<MenuItem checked={choice.scope === current.scope} shortcut={choice.key || undefined} onselect={() => onpick(choice.scope)}>
				{#snippet leading()}{@render dot(choice)}{/snippet}
				{choice.name}
			</MenuItem>
		{:else}
			<div class="p-mhead" role="presentation">No project matches "{query}"</div>
		{/each}
		{#if onnew}
			<MenuDivider />
			<MenuItem icon="plus" onselect={onnew}>New project…</MenuItem>
		{/if}
	</Menu>
{/if}
