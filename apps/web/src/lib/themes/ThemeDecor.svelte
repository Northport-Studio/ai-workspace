<script lang="ts">
	/*
	 * The one slot where a theme's decoration is mounted, over the main column (outside the doc). Stateless: it
	 * loads the decoration of the theme chosen, if it has one, and hands it the few actions it may trigger.
	 * Nothing renders for Light, Dark or a theme without decoration.
	 *
	 * A decoration never covers the page. Its skin reserves strips at the column's edges with `--decor-top`,
	 * `--decor-left` and `--decor-bottom` (set on `[data-skin]`): the page after this slot moves aside by that much,
	 * and the decoration draws only inside those strips, on every page and whatever the chat does. On a narrow
	 * screen there is no room to spare, so the decoration and its strips are not shown.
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
	<div class="theme-decor pointer-events-none absolute inset-0 z-10 overflow-hidden" data-theme-decor={skin.id} aria-hidden="true"><Decor {actions} /></div>
{/if}

<style>
	/* The strips the skin reserves: the page (the slot's next siblings) gives them up. */
	@media (min-width: 900px) {
		:global([data-theme-decor] ~ *) {
			margin-left: var(--decor-left, 0px);
		}
		:global([data-theme-decor] + *) {
			margin-top: var(--decor-top, 0px);
		}
		:global([data-theme-decor] ~ :last-child) {
			margin-bottom: var(--decor-bottom, 0px);
		}
	}
	@media (max-width: 899.98px) {
		.theme-decor {
			display: none;
		}
	}
</style>
