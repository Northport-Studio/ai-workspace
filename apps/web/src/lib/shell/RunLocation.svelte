<script lang="ts">
	import { Menu, MenuDivider, MenuItem, StatusDot, StatusItem } from "@yard/shared/ui";
	import type { RunLocationOption } from "./panel/status.svelte.ts";

	/**
	 * The status bar's run location (plan F41): where new runs of the project go, and a menu to change it (Automatic,
	 * Yard cloud, each computer with whether it is online), then Add a computer.
	 */
	interface Props {
		current: RunLocationOption;
		options: readonly RunLocationOption[];
		/** The project's name, or null for every project. */
		project: string | null;
		onpick: (value: string | null) => void;
		onadd: () => void;
	}

	let { current, options, project, onpick, onadd }: Props = $props();

	// ui-state: the menu is open
	let open = $state(false);
	// ui-state: the item, the menu's anchor
	let anchor = $state<HTMLElement | null>(null);
</script>

<span class="loc" bind:this={anchor} data-shell="run-location">
	<StatusItem icon={current.icon} label="Runs on {current.label}" tone={current.online ? undefined : "warn"} aria-haspopup="menu" aria-expanded={open} onpress={() => (open = !open)} />
</span>

{#if open}
	<Menu {anchor} placement="top-start" width={280} label="Run location" onclose={() => (open = false)}>
		<div class="head p-c3">New runs {project ? `of ${project}` : ""} go to</div>
		{#each options as option (option.value ?? "auto")}
			<MenuItem checked={option.value === current.value} onselect={() => ((open = false), onpick(option.value))}>
				{#snippet leading()}<StatusDot tone={option.online ? "ok" : "idle"} label={option.online ? "Online" : "Offline"} size={6} />{/snippet}
				<span class="opt"><span class="name">{option.label}</span><span class="sub">{option.hint}</span></span>
			</MenuItem>
		{/each}
		<MenuDivider />
		<MenuItem icon="plus" onselect={() => ((open = false), onadd())}>Add a computer</MenuItem>
	</Menu>
{/if}

<style>
	.loc {
		display: inline-flex;
		align-self: stretch;
		align-items: center;
	}
	.opt {
		display: flex;
		flex-direction: column;
		min-width: 0;
		line-height: 1.3;
	}
	.name,
	.sub {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* The row's own colour, dimmed: it stays readable on the selected row's solid fill. */
	.sub {
		font-size: var(--text-sm);
		opacity: 0.72;
	}
	.head {
		padding: 6px 10px 4px;
		font-size: var(--text-sm);
	}
</style>
