<script lang="ts">
	/*
	 * The command layer of every page (F40), mounted once by the root layout: listens for keys (the registry, capture
	 * phase), turns the `org`, `project` and `desktop` contexts on from the address, provides the palette's commands
	 * (⌘K search, ⌘P projects, ⌘⇧P commands, ⌘O files), the `?` sheet and the `G` keys, and draws the palette and the sheet.
	 */
	import { onMount, untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { Hotkeys } from "#lib/hotkeys.svelte.ts";
	import { ALL, placeById, placeOfPath } from "#lib/shell/places.ts";
	import type { GlobalPalette, PaletteMode } from "./palette.svelte.ts";
	import PaletteHost from "./PaletteHost.svelte";
	import { desktopCommandOf } from "./desktop.ts";
	import type { CommandRegistry } from "./registry.svelte.ts";
	import ShortcutsSheet, { mergeListings } from "./ShortcutsSheet.svelte";

	interface Props {
		/** The app's commands. */
		commands: CommandRegistry;
		palette: GlobalPalette;
		/** The older key table, whose rows the sheet lists too. */
		hotkeys: Pick<Hotkeys, "listing">;
	}

	let { commands, palette, hotkeys }: Props = $props();

	let sheet = $state(false); // ui-state: the `?` sheet is open

	const org = $derived(page.params.org ?? null);
	const scope = $derived(org ? (placeOfPath(page.url.pathname, org)?.scope ?? null) : null);
	const project = $derived(scope && scope !== ALL ? scope : null);

	onMount(() => {
		const off = commands.install();
		const desktop = "__TAURI_INTERNALS__" in window ? commands.enter("desktop") : null;
		// The desktop app's native menu (`@yard/shared/commands`) sends its item to an open Yard window as `yard-command`.
		const fromMenu = (event: Event) => {
			const id = desktopCommandOf(event);
			if (id) commands.run(id);
		};
		window.addEventListener("yard-command", fromMenu);
		return () => {
			off();
			desktop?.();
			window.removeEventListener("yard-command", fromMenu);
		};
	});

	$effect(() => {
		if (!org) return;
		return commands.enter("org");
	});
	$effect(() => {
		if (!project) return;
		return commands.enter("project");
	});
	$effect(() => {
		const next = { org, project, path: page.url.pathname };
		if (next.org !== untrack(() => palette.context.org)) palette.refreshProjects();
		palette.context = next;
	});

	const GO: Record<string, string> = { home: "home", inbox: "inbox", items: "items", chat: "chat", docs: "docs", files: "files", runs: "runs", automations: "automations" };

	$effect(() => {
		const modes: PaletteMode[] = ["search", "commands", "files", "people", "items"];
		const offs = [
			...modes.map((mode) => commands.provide(`palette.${mode}`, () => palette.toggle(mode))),
			// ⌘P is the project switcher: while the sidebar's scope picker shows, the org layout's handler opens it
			// (provided before or after this one, so this one passes to it rather than opening the Projects mode).
			commands.provide("palette.projects", () => (document.querySelector(".p-sidebar .p-scope")?.checkVisibility() ? false : palette.toggle("projects"))),
			commands.provide("shortcuts", () => void (sheet = !sheet)),
		];
		return () => offs.forEach((off) => off());
	});

	$effect(() => {
		const at = org;
		if (!at) return;
		const where = scope ?? ALL;
		const offs = [
			...Object.entries(GO).map(([id, app]) => commands.provide(`go.${id}`, () => void goto(placeById(app)?.href(where, at) ?? `/${at}/${where}/${app}`))),
			commands.provide("go.settings", () => void goto(`/${at}/settings`)),
		];
		return () => offs.forEach((off) => off());
	});

	// The older table's rows (a canvas's, a workspace's) are on the sheet too until they move into the registry.
	const groups = $derived(
		mergeListings(
			commands.listing,
			hotkeys.listing.map((g) => ({ group: g.group, items: g.items.map((i) => ({ id: `${i.keys}:${i.label}`, ...i })) })),
		),
	);
</script>

<PaletteHost {palette} />
{#if sheet}
	<ShortcutsSheet {groups} onclose={() => (sheet = false)} />
{/if}
