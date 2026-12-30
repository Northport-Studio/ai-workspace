<script lang="ts">
	/*
	 * The organisation's and the workspace's palette rows, in the global palette (F40, `#lib/commands`): this no longer
	 * draws a palette or owns ⌘K. It adds its `CommandPalette`'s rows (projects, files, docs, people, actions of the
	 * workspace) to the global palette's search mode, and a `palette.show()` (the top bar's search button) opens the
	 * global one. The layouts that mount it go when their pages move into the new shell; then this file goes too.
	 */
	import { untrack } from "svelte";
	import { globalPalette } from "#lib/commands/palette.svelte.ts";
	import type { Hotkey } from "#lib/hotkeys.svelte.ts";
	import type { CommandPalette } from "./palette.svelte.ts";

	interface Props {
		palette: CommandPalette;
		placeholder?: string;
		/** Kept for the layouts that pass it; the key is the registry's now. */
		register?: (rows: Hotkey[]) => () => void;
	}

	let { palette }: Props = $props();
	// The global palette, from the root layout.
	const global = globalPalette();

	/** Rows while nothing is typed (the suggested ones), and while searching. */
	const IDLE_ROWS = 8;
	const ROWS = 30;

	$effect(() => {
		const legacy = palette;
		return global.addSource({
			id: "here",
			opened: () => {
				legacy.show();
				legacy.open = false;
			},
			query: (q) => legacy.search(q),
			rows: () =>
				legacy.rows.slice(0, legacy.query.trim() ? ROWS : IDLE_ROWS).map((c) => ({
					id: c.id,
					label: c.title,
					icon: c.icon,
					type: c.hint,
					shortcut: c.shortcut,
					group: c.section,
					run: ({ newTab }) => {
						if (newTab && c.href) window.open(c.href, "_blank", "noopener");
						else c.run();
					},
				})),
		});
	});

	// `palette.show()` from a button: the global palette opens instead.
	$effect(() => {
		if (!palette.open) return;
		untrack(() => {
			global.show("search");
		});
	});
</script>
