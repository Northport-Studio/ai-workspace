<script lang="ts">
	import "../app.css";
	import { onMount } from "svelte";
	import { beforeNavigate } from "$app/navigation";
	import { installTooltips, Toaster } from "@yard/shared/ui";
	import { palette } from "#lib/commands/app.ts";
	import CommandsRoot from "#lib/commands/CommandsRoot.svelte";
	import { setGlobalPalette } from "#lib/commands/palette.svelte.ts";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { hotkeys } from "#lib/hotkeys.svelte.ts";
	import { objects, setObjectCache } from "#lib/shell/chip/resolve.svelte.ts";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { undoDeletes } from "#lib/state/undo-delete.svelte.ts";
	import { undo } from "#lib/undo/undo.svelte.ts";

	let { children } = $props();

	// Every object chip looks up through one cache; the older palettes add their rows to the one palette.
	setObjectCache(objects);
	setGlobalPalette(palette);

	// Theme and text size are applied before the first paint by static/theme.js; this keeps them following the system.
	void appearance;
	onMount(() => installTooltips());
	// The one Undo (F49) provides ⌘Z / ⌘⇧Z to the registry while there is something to take back.
	onMount(() => undo.connect(commands, toasts));
	// A delete waiting for its Undo is done when the person leaves the place it was made in, or closes the tab.
	beforeNavigate(({ to }) => {
		if (to?.url) {
			undoDeletes.leave(to.url.pathname);
			undo.leave(to.url.pathname);
		}
	});
</script>

<svelte:window onpagehide={() => undoDeletes.flush(true)} />

<!-- The default; pages set their own. -->
<svelte:head><title>Yard</title></svelte:head>

{@render children()}

<CommandsRoot {commands} {palette} {hotkeys} />
<Toaster toasts={toasts.items} ondismiss={(id) => toasts.dismiss(id)} onaction={(id) => toasts.act(id)} onhold={(id, by, held) => toasts.hold(id, by, held)} />
