<script lang="ts">
	import { Icon, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import type { RunLocationOption, RunLocationState } from "./panel/status.svelte.ts";

	/**
	 * The status bar's run location (plan F41, Pane's `.p-runloc`): a dot, the location and a caret; its menu ("Run
	 * on", Pane's `#m-loc`) lists Automatic, Yard cloud and each computer with what it is and whether it is online
	 * (`.p-loc-mi`), then Manage machines…. Waiting for an offline computer turns it amber, an unreachable one red.
	 */
	interface Props {
		current: RunLocationOption;
		options: readonly RunLocationOption[];
		/** The project's name, or null for every project. */
		project: string | null;
		/** How it stands; unset is fine. */
		health?: RunLocationState;
		onpick: (value: string | null) => void;
		/** Manage machines… (the settings page). */
		onadd: () => void;
	}

	let { current, options, project, health = { tone: "ok", label: null }, onpick, onadd }: Props = $props();

	// ui-state: the menu is open
	let open = $state(false);
	// ui-state: the button, the menu's anchor
	let anchor = $state<HTMLElement | null>(null);

	const shown = $derived(health.label ?? current.label);
</script>

<button
	bind:this={anchor}
	type="button"
	class={["p-runloc", health.tone !== "ok" && `is-${health.tone}`]}
	data-loc={current.loc ?? "remote"}
	data-shell="run-location"
	aria-haspopup="menu"
	aria-expanded={open}
	aria-label="Runs on {current.label}{health.label ? `: ${health.label}` : ''}"
	data-tip="Where new runs {project ? `of ${project} ` : ''}go"
	onclick={() => (open = !open)}
>
	<span class="p-status" aria-hidden="true"></span>
	<Icon name={current.icon} class="p-i" />
	<span class="p-runloc-label">{shown}</span>
	<Icon name="chevron-up" class="p-i" />
</button>

{#if open}
	<Menu {anchor} placement="top-start" wide label="Run location" onclose={() => (open = false)}>
		<div class="p-mhead" role="presentation">Run on{project ? ` · ${project}` : ""}</div>
		{#each options as option (option.value ?? "auto")}
			<div class="contents loc-row" data-loc={option.loc ?? "remote"}>
				<MenuItem checked={option.value === current.value} onselect={() => ((open = false), onpick(option.value))}>
					{#snippet leading()}<Icon name={option.icon} class="p-i" />{/snippet}
					<span class="p-loc-text">{option.label}<small>{option.hint}</small></span>
				</MenuItem>
			</div>
		{/each}
		<MenuDivider />
		<MenuItem icon="settings" onselect={() => ((open = false), onadd())}>Manage machines…</MenuItem>
	</Menu>
{/if}

<style>
	.contents {
		display: contents;
	}
	/* Pane's `.p-loc-mi`: two lines (the name, what it is); MenuItem draws the row, so the class goes on through here. */
	.loc-row > :global([role^="menuitem"]) {
		height: auto;
		min-height: 40px;
		padding-top: 5px;
		padding-bottom: 5px;
		align-items: flex-start;
	}
	.p-loc-text {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
	}
	.p-loc-text small {
		font-size: var(--text-sm);
		color: var(--text-3);
	}
	.loc-row > :global([role^="menuitem"]:is(:hover, :focus) .p-loc-text small) {
		color: inherit;
		opacity: 0.8;
	}
	.p-runloc.is-warn > .p-status {
		background: var(--warning);
	}
	.p-runloc.is-danger > .p-status {
		background: var(--danger);
	}
</style>
