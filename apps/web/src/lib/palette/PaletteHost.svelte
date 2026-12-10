<script lang="ts">
	/* Draws a command palette and owns its key (⌘K / Ctrl+K): the organisation and the workspace layouts each mount one. */
	import { CommandPalette as PaletteView } from "@yard/shared/ui";
	import { formatKeys, KEYS, matches, type Hotkey } from "#lib/hotkeys.svelte.ts";
	import { ACT_KEYS, type CommandPalette } from "./palette.svelte.ts";

	interface Props {
		palette: CommandPalette;
		placeholder?: string;
		/** Puts the palette's key on the page (`hotkeys.register`); gives back what takes it away. */
		register: (rows: Hotkey[]) => () => void;
	}

	let { palette, placeholder, register }: Props = $props();

	$effect(() =>
		register([
			{
				keys: KEYS.palette,
				label: "Search",
				group: "General",
				whileTyping: true,
				// A terminal keeps its own Ctrl+K.
				when: (event) => !(event.target instanceof Element && event.target.closest(".xterm")),
				run: () => palette.toggle(),
			},
		]),
	);
</script>

{#if palette.open}
	<PaletteView
		query={palette.query}
		sections={palette.sections}
		selected={palette.selected}
		shortcut={formatKeys(KEYS.palette)}
		{placeholder}
		oninput={(query) => palette.search(query)}
		onmove={(delta) => palette.move(delta)}
		onpick={(index) => palette.pick(index)}
		onclose={() => palette.close()}
		onact={palette.canAct ? () => palette.act() : undefined}
		actShortcut={formatKeys(ACT_KEYS)}
		actLabel="search everything"
		chips={palette.actionsFor ? undefined : palette.chips}
		chip={palette.parsed.scope}
		onchip={(id) => palette.setScope(id)}
		onbeside={palette.chips.length ? (index) => palette.beside(index) : undefined}
		onadd={palette.chips.length ? (index) => palette.addToChat(index) : undefined}
		onactions={palette.chips.length ? (index) => palette.showActions(index) : undefined}
		onshortcut={(event) => {
			if (!matches(KEYS.palette, event)) return false;
			palette.close();
			return true;
		}}
	/>
{/if}
