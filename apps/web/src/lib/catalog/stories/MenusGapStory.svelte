<script lang="ts">
	// F23: the palette, the menu bar and the date picker with demo data. State stands in for the host.
	import { DatePicker, MenuBar, Palette, type DateRange, type MenuBarMenu, type PaletteItem } from "@yard/shared/ui";

	interface Props {
		kind: "Palette" | "MenuBar" | "DatePicker";
		loading?: boolean;
		scoped?: boolean;
		empty?: boolean;
		mode?: "single" | "range";
		inline?: boolean;
	}

	let { kind, loading = false, scoped = false, empty = false, mode = "single", inline = false }: Props = $props();

	const ITEMS: PaletteItem[] = [
		{ id: "open-spec", label: "Open spec.md", icon: "file-text", type: "File", group: "Recent" },
		{ id: "bulk", label: "Bulk select in lists", icon: "circle-dot", type: "Issue", group: "Recent" },
		{ id: "new-issue", label: "New issue", icon: "plus", shortcut: "C", type: "Command", group: "Commands" },
		{ id: "toggle-theme", label: "Toggle dark theme", icon: "moon", type: "Command", group: "Commands" },
		{ id: "terminal", label: "Toggle terminal", icon: "terminal", shortcut: "⌃J", type: "Command", group: "Commands" },
		{ id: "settings", label: "Open settings", icon: "settings", shortcut: "⌘,", type: "Command", group: "Commands" },
	];

	const MENUS: MenuBarMenu[] = [
		{
			label: "File",
			items: [
				{ id: "new", label: "New file", shortcut: "⌘N" },
				{ id: "open", label: "Open…", shortcut: "⌘O" },
				{ id: "s1", separator: true },
				{ id: "close", label: "Close tab", shortcut: "⌘W" },
			],
		},
		{
			label: "Edit",
			items: [
				{ id: "undo", label: "Undo", shortcut: "⌘Z" },
				{ id: "redo", label: "Redo", shortcut: "⇧⌘Z" },
				{ id: "s2", separator: true },
				{ id: "find", label: "Find", shortcut: "⌘F" },
			],
		},
		{ label: "View", items: [{ id: "sidebar", label: "Sidebar", checked: true }, { id: "panel", label: "Bottom panel", shortcut: "⌃J" }] },
		{ label: "Help", items: [{ id: "docs", label: "Documentation" }] },
	];

	let query = $state(""); // ui-state: catalog demo
	let scope = $state<string | null>(null); // ui-state: catalog demo
	let open = $state(true); // ui-state: catalog demo
	let last = $state(""); // ui-state: catalog demo
	let date = $state<Date | DateRange | null>(null); // ui-state: catalog demo
	$effect(() => {
		scope = scoped ? ">" : null;
	});
	$effect(() => {
		void mode;
		date = null;
	});

	const shown = $derived(
		empty ? [] : ITEMS.filter((i) => (!scope || i.type === "Command") && i.label.toLowerCase().includes(query.toLowerCase())),
	);
</script>

{#if kind === "Palette"}
	<div class="flex w-full max-w-[640px] flex-col gap-2">
		{#if open}
			<Palette
				inline
				open
				{query}
				{loading}
				items={shown}
				scopes={[
					{ key: ">", label: "Commands" },
					{ key: "#", label: "Issues" },
				]}
				scope={scope ?? undefined}
				onQuery={(q) => (query = q)}
				onScope={(k) => (scope = k)}
				onSelect={(it, { newTab }) => (last = `${it.label}${newTab ? " in a new tab" : ""}`)}
				onClose={() => (open = false)}
			/>
		{:else}
			<button type="button" class="p-btn self-start" onclick={() => (open = true)}>Open the palette</button>
		{/if}
		{#if last}<span class="text-(length:--text-sm)/(--lh) text-(--text-3)">Ran: {last}</span>{/if}
	</div>
{:else if kind === "MenuBar"}
	<div class="flex h-[220px] w-full max-w-[560px] flex-col gap-2">
		<MenuBar menus={MENUS} onSelect={(id) => (last = id)} />
		{#if last}<span class="text-(length:--text-sm)/(--lh) text-(--text-3)">Picked: {last}</span>{/if}
	</div>
{:else}
	<!-- self-start: the frame grows to fit a dialog, and the picker stays at its top rather than mid-frame. -->
	<div class="flex w-full max-w-[520px] items-start self-start {inline ? '' : 'min-h-[400px]'}">
		{#key mode}
			<DatePicker label="Due date" {mode} {inline} value={date} today={new Date(2026, 11, 30)} onChange={(v) => (date = v)} />
		{/key}
	</div>
{/if}
