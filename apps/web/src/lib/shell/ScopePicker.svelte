<script lang="ts">
	import { Icon } from "@yard/shared/ui";
	import { portal } from "@yard/shared/ui/anchor.ts";
	import { floating } from "@yard/shared/ui/controls/floating.ts";
	import { ALL } from "./places.ts";
	import type { ScopeChoice } from "./shell.svelte.ts";

	/**
	 * The scope under the org (Pane's `.p-side-scope`): All projects or one project, by its colour, name and key.
	 * Choosing one keeps the app (Items stays Items). Its panel (Pane's `.p-scope-menu`) is a pick from a list, so it is
	 * a combobox, not a menu: the "Find a project" field keeps the keyboard and Up/Down move through All projects (⌘0),
	 * the org's projects under their heading, and New project…; Enter picks, Escape clears the field, then closes.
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

	const uid = $props.id();
	// ui-state: the button the panel hangs off
	let button = $state<HTMLButtonElement | null>(null);
	// ui-state: the "Find a project" filter's text
	let query = $state("");
	// ui-state: the highlighted row (its place in `rows`); -1 until the list is moved through
	let active = $state(-1);

	const all = $derived(scopes.find((s) => s.scope === ALL));
	const projects = $derived.by(() => {
		const q = query.trim().toLowerCase();
		const list = scopes.filter((s) => s.scope !== ALL);
		return q ? list.filter((s) => s.name.toLowerCase().includes(q) || s.key.toLowerCase().includes(q)) : list;
	});
	const showAll = $derived(!!all && !query);
	/** Every row Up/Down moves through, in the order drawn. */
	const rows = $derived<{ id: string; pick: () => void }[]>([
		...(showAll ? [{ id: `${uid}-all`, pick: () => onpick(ALL) }] : []),
		...projects.map((p) => ({ id: `${uid}-p-${p.scope}`, pick: () => onpick(p.scope) })),
		...(onnew ? [{ id: `${uid}-new`, pick: () => onnew() }] : []),
	]);
	const activeId = $derived(rows[active]?.id);
	const isActive = (id: string) => activeId === id;

	function toggle() {
		query = "";
		active = -1;
		onopen(!open);
	}

	function close() {
		button?.focus();
		onopen(false);
	}

	function focusLater(input: HTMLInputElement) {
		const timer = setTimeout(() => input.focus());
		return () => clearTimeout(timer);
	}

	function keydown(event: KeyboardEvent) {
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			if (!rows.length) return;
			const step = event.key === "ArrowDown" ? 1 : -1;
			active = active < 0 ? (step > 0 ? 0 : rows.length - 1) : (active + step + rows.length) % rows.length;
			document.getElementById(rows[active]!.id)?.scrollIntoView({ block: "nearest" });
		} else if (event.key === "Enter") {
			const row = rows[active] ?? (query ? rows.find((r) => r.id.startsWith(`${uid}-p-`)) : undefined);
			if (!row) return;
			event.preventDefault();
			row.pick();
		} else if (event.key === "Tab") {
			onopen(false);
		}
	}

	function escape() {
		if (query) {
			query = "";
			active = -1;
		} else close();
	}
</script>

{#snippet dot(choice: ScopeChoice)}
	<span class={["p-pdot", choice.hue === null ? "all" : `p-hue${choice.hue}`]} aria-hidden="true"></span>
{/snippet}

{#snippet option(id: string, choice: ScopeChoice, keys: string | undefined)}
	<!-- The field keeps the keyboard (aria-activedescendant); a row is picked by pointer here. -->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<div {id} role="option" tabindex="-1" aria-selected={choice.scope === current.scope} class={["p-mi h-auto min-h-[26px] w-full py-1 max-sm:min-h-10", isActive(id) && "is-active"]} onpointermove={() => (active = rows.findIndex((r) => r.id === id))} onclick={() => rows.find((r) => r.id === id)?.pick()}>
		<span class="p-mcheck" aria-hidden="true"></span>
		{@render dot(choice)}
		<span class="min-w-0 flex-1 truncate">{choice.name}</span>
		{#if keys}<span class="p-shortcut">{keys}</span>{/if}
	</div>
{/snippet}

<div class="p-side-scope">
	<button bind:this={button} type="button" class="p-scope" aria-haspopup="dialog" aria-expanded={open} aria-label="Scope: {current.name}" data-tip="Project scope, kept across apps" data-tip-kbd={pickerKeys} onclick={toggle}>
		{@render dot(current)}
		<span class="p-scope-name">{current.name}</span>
		{#if current.key}<span class="p-scope-key">{current.key}</span>{/if}
		<Icon name="chevrons-up-down" class="p-i" />
	</button>
</div>
{#if open}
	<div use:portal use:floating={{ anchor: button, placement: "bottom-start", onoutside: () => onopen(false), onescape: escape }} role="dialog" aria-label="Scope" tabindex="-1" class="p-menu is-open p-scope-menu">
		<div class="p-search sm p-menu-search">
			<Icon name="search" size="sm" class="p-i" />
			<input
				{@attach focusLater}
				type="search"
				role="combobox"
				placeholder="Find a project"
				aria-label="Find a project"
				aria-expanded="true"
				aria-autocomplete="list"
				aria-controls="{uid}-projects{showAll ? ` ${uid}-everything` : ''}"
				aria-activedescendant={activeId}
				bind:value={query}
				oninput={() => (active = -1)}
				onkeydown={keydown}
			/>
		</div>
		{#if showAll && all}
			<div id="{uid}-everything" role="listbox" aria-label="Every project">
				{@render option(`${uid}-all`, all, allKeys)}
			</div>
			<div role="separator" class="p-msep"></div>
		{/if}
		<div class="p-mhead" id="{uid}-head">{orgName ? `Projects in ${orgName}` : "Projects"}</div>
		<div id="{uid}-projects" role="listbox" aria-labelledby="{uid}-head">
			{#each projects as choice (choice.scope)}
				{@render option(`${uid}-p-${choice.scope}`, choice, choice.key || undefined)}
			{/each}
		</div>
		{#if !projects.length}
			<div class="p-mhead">No project matches "{query}"</div>
		{/if}
		{#if onnew}
			<div role="separator" class="p-msep"></div>
			<button type="button" id="{uid}-new" tabindex="-1" class={["p-mi h-auto min-h-[26px] w-full py-1 text-left max-sm:min-h-10", isActive(`${uid}-new`) && "is-active"]} onpointermove={() => (active = rows.length - 1)} onclick={() => onnew()}>
				<Icon name="plus" class="p-i" />
				<span class="min-w-0 flex-1 truncate">New project…</span>
			</button>
		{/if}
	</div>
{/if}

<style>
	/* The chosen scope's dot in the check slot, as a menu's checked radio row draws it (`.p-mi[aria-checked]`). */
	.p-scope-menu [role="option"] .p-mcheck::before {
		content: "";
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: currentColor;
		visibility: hidden;
	}
	.p-scope-menu [role="option"][aria-selected="true"] .p-mcheck::before {
		visibility: visible;
	}
</style>
