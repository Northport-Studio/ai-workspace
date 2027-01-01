<script lang="ts">
	import { Icon, Menu, MenuItem } from "@yard/shared/ui";
	import type { ShellCrumb } from "./panel/crumbs.ts";

	/**
	 * The top bar's breadcrumbs (plan F39, Pane's `.p-crumbs`): each step a link, and beside a step with siblings a
	 * chevron that opens them (the other orgs, projects, apps, objects). The last step is the page.
	 */
	interface Props {
		crumbs: readonly ShellCrumb[];
		goto: (href: string) => void;
	}

	let { crumbs, goto }: Props = $props();

	// ui-state: which step's menu is open
	let open = $state<number | null>(null);
	const menuOf = $derived(open === null ? null : (crumbs[open] ?? null));
	// ui-state: the open menu's chevron, its anchor
	let anchor = $state<HTMLElement | null>(null);

	function toggle(i: number, event: MouseEvent) {
		anchor = event.currentTarget as HTMLElement;
		open = open === i ? null : i;
	}
</script>

<nav class="p-crumbs shell-crumbs" aria-label="Location" data-shell="crumbs">
	{#each crumbs as crumb, i (i)}
		{#if i > 0}<Icon name="chevron-right" class="p-i" />{/if}
		{#if crumb.href}
			<a href={crumb.href} class={{ "p-crumb-proj": crumb.hue != null }}>{#if crumb.hue != null}<span class="p-pdot p-hue{crumb.hue}" aria-hidden="true"></span>{/if}{crumb.label}</a>
		{:else}
			<span class={{ "p-crumb-proj": crumb.hue != null }} aria-current="page">{#if crumb.hue != null}<span class="p-pdot p-hue{crumb.hue}" aria-hidden="true"></span>{/if}{crumb.label}</span>
		{/if}
		{#if crumb.menu.length > 1}
			<button type="button" class="p-ib sm sib" aria-label={crumb.menuLabel} aria-haspopup="menu" aria-expanded={open === i} data-crumb-menu={i} onclick={(e) => toggle(i, e)}><Icon name="chevron-down" size={12} class="p-i" /></button>
		{/if}
	{/each}
</nav>

{#if menuOf}
	<Menu {anchor} label={menuOf.menuLabel} onclose={() => (open = null)}>
		{#each menuOf.menu as choice (choice.href + choice.label)}
			<MenuItem checked={choice.current} onselect={() => ((open = null), goto(choice.href))}>
				{#snippet leading()}{#if choice.hue != null}<span class="p-pdot p-hue{choice.hue}" aria-hidden="true"></span>{/if}{/snippet}
				{choice.label}
			</MenuItem>
		{/each}
	</Menu>
{/if}

<style>
	.shell-crumbs {
		min-width: 0;
		overflow: hidden;
	}
	.shell-crumbs > a,
	.shell-crumbs > span {
		min-width: 3ch;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.shell-crumbs > :global(.p-i),
	.sib {
		flex: none;
	}
	.shell-crumbs > [aria-current="page"] {
		color: var(--text);
		font-weight: 500;
	}
	/* A 24px target (WCAG 2.5.8), drawn where the 18px one was: the margins take the extra back. */
	.sib {
		width: 24px;
		height: 24px;
		margin: -3px -3px -3px -7px;
		color: var(--text-3);
	}
</style>
