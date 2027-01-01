<script lang="ts">
	/*
	 * The Product mega menu (O40): Pane's `.p-menu.p-site-mega`, three columns of links, the "New in …" card from the
	 * changelog and a foot with ⌘K, the platforms and the status line. Arrows move between rows (Left and Right between
	 * columns), Home and End jump, Esc closes it and gives focus back to the Product button (lib/site/menu-keys.ts).
	 */
	import { Icon } from "@yard/shared/ui";
	import { focusFirstItem, onMenuKey } from "#lib/site/menu-keys.ts";
	import type { StatusLine } from "#lib/site/status-strip.svelte.ts";
	import type { SiteMenuColumn } from "./content.ts";

	interface Props {
		id: string;
		open: boolean;
		columns: SiteMenuColumn[];
		/** The card at the end: the latest release from the changelog. */
		feature: { version: string; title: string; body: string; href: string };
		status: StatusLine;
		/** Where the menu's left edge goes, in pixels from the window's left. */
		left: number;
		onclose: (refocus: boolean) => void;
	}

	let { id, open, columns, feature, status, left, onclose }: Props = $props();
	let root = $state<HTMLElement>(); // ui-state: the menu element, to move focus in it

	$effect(() => {
		if (open) focusFirstItem(root);
	});
</script>

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div bind:this={root} {id} class={["p-menu p-site-mega site-menu-pos", open && "is-open"]} style:top="49px" style:left="{left}px" role="menu" aria-label="Product" tabindex="-1" onkeydown={(event) => root && onMenuKey(event, root, onclose)} data-site-mega>
	{#each columns as column (column.heading)}
		<div class="p-site-mega-col" data-menu-col>
			<div class="p-mhead">{column.heading}</div>
			{#each column.items as item (item.label)}
				<a class="p-mi" role="menuitem" tabindex="-1" href={item.href} onclick={() => onclose(false)}>
					<span class="p-site-mi-ic"><Icon name={item.icon} class={["p-i", item.tone].filter(Boolean).join(" ")} /></span>
					<span class="p-site-mi-text"><b>{item.label}</b>{#if item.note}<small>{item.note}</small>{/if}</span>
				</a>
			{/each}
		</div>
	{/each}
	<div class="p-site-mega-feature" data-menu-col>
		<span class="p-badge accent" style:width="fit-content">New in {feature.version}</span>
		<div class="t">{feature.title}</div>
		<div class="d">{feature.body}</div>
		<a class="p-site-more" role="menuitem" tabindex="-1" href={feature.href} onclick={() => onclose(false)}>Read the changelog<Icon name="arrow-right" class="p-i" /></a>
	</div>
	<div class="p-site-mega-foot">
		<span><Icon name="command" class="p-i" /><span class="p-kbd">⌘K</span> in the app opens anything</span>
		<span><Icon name="laptop" class="p-i" />macOS</span>
		<span><Icon name="monitor" class="p-i" />Windows and Linux</span>
		<span><Icon name="globe" class="p-i" />Web</span>
		<a href={status.href} role="menuitem" tabindex="-1" style:margin-left="auto" onclick={() => onclose(false)} data-site-status={status.tone}>
			<span class={["p-status", status.tone]}></span>
			{status.label}
		</a>
	</div>
</div>
