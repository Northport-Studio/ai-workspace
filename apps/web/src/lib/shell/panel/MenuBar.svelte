<script lang="ts">
	import { MenuBar } from "@yard/shared/ui";
	import type { CommandRegistry } from "#lib/commands/registry.svelte.ts";
	import { menusFrom } from "./menubar.ts";

	/**
	 * The menu bar over the shell (F41): on in the desktop app's webview, a choice in the browser (View, "Toggle
	 * menu bar"). Its rows are the registry's commands; a pick runs the command, so no key of its own is listened to.
	 */
	interface Props {
		registry: CommandRegistry;
	}

	let { registry }: Props = $props();

	const menus = $derived(menusFrom(registry.runnable, (id) => registry.keysOf(id)));
</script>

{#if menus.length}
	<div class="shell-menubar" data-shell="menubar">
		<MenuBar {menus} label="Yard" onSelect={(id) => registry.run(id)} />
	</div>
{/if}

<style>
	.shell-menubar {
		grid-column: 1 / -1;
		border-bottom: 1px solid var(--line);
		background: var(--panel);
	}
</style>
