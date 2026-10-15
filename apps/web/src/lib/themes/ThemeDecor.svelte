<script lang="ts">
	/*
	 * The one slot where a theme's decoration is mounted, over the main column (outside the doc). Stateless: it
	 * loads the decoration of the theme chosen, if it has one, and hands it the few actions it may trigger.
	 * Nothing renders for Light, Dark or a theme without decoration.
	 */
	import type { Component } from "svelte";
	import type { ThemeActions, ThemeDef } from "./registry.ts";

	interface Props {
		skin: ThemeDef | undefined;
		actions: ThemeActions;
	}

	let { skin, actions }: Props = $props();

	let loaded = $state.raw<{ id: string; component: Component<{ actions: ThemeActions }> } | null>(null);
	$effect(() => {
		const current = skin;
		if (!current?.decor) {
			loaded = null;
			return;
		}
		let live = true;
		void current.decor().then((module) => {
			if (live) loaded = { id: current.id, component: module.default };
		});
		return () => {
			live = false;
		};
	});
</script>

{#if skin && loaded && loaded.id === skin.id}
	{@const Decor = loaded.component}
	<div class="pointer-events-none absolute inset-0 z-10 overflow-hidden" data-theme-decor={skin.id} aria-hidden="true"><Decor {actions} /></div>
{/if}
