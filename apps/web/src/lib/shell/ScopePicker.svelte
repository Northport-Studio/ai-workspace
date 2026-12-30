<script lang="ts">
	import { Icon, Menu, MenuItem } from "@yard/shared/ui";
	import type { ScopeChoice } from "./shell.svelte.ts";

	/**
	 * The scope under the org (Pane's `.p-side-scope`): All projects or one project, by its colour, name and key.
	 * Choosing one keeps the app (Items stays Items).
	 */
	interface Props {
		current: ScopeChoice;
		scopes: ScopeChoice[];
		open: boolean;
		onopen: (open: boolean) => void;
		onpick: (scope: string) => void;
	}

	let { current, scopes, open, onopen, onpick }: Props = $props();

	// ui-state: the button the menu hangs off
	let button = $state<HTMLButtonElement | null>(null);
</script>

{#snippet dot(choice: ScopeChoice)}
	<span class={["p-pdot", choice.hue === null ? "all" : `p-hue${choice.hue}`]} aria-hidden="true"></span>
{/snippet}

<div class="p-side-scope">
	<button bind:this={button} type="button" class="p-scope" aria-haspopup="menu" aria-expanded={open} aria-label="Scope: {current.name}" onclick={() => onopen(!open)}>
		{@render dot(current)}
		<span class="p-scope-name">{current.name}</span>
		{#if current.key}<span class="p-scope-key">{current.key}</span>{/if}
		<Icon name="chevrons-up-down" class="p-i" />
	</button>
</div>
{#if open}
	<Menu anchor={button} label="Scope" class="p-scope-menu" onclose={() => onopen(false)}>
		{#each scopes as choice (choice.scope)}
			<MenuItem checked={choice.scope === current.scope} hint={choice.key || undefined} onselect={() => onpick(choice.scope)}>
				{#snippet leading()}{@render dot(choice)}{/snippet}
				{choice.name}
			</MenuItem>
		{/each}
	</Menu>
{/if}
