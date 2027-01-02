<script lang="ts">
	import { Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import { contextMenuAt, type MenuPoint } from "@yard/shared/ui/controls/context-menu.ts";

	/**
	 * The right-click menu of anything that leads to a page of the app and has no menu of its own: open it here, in a new
	 * tab, beside this page, or in a browser tab, and copy its link. A row that has its own menu keeps it (it cancels the
	 * event first); Shift and a right-click is the browser's, as everywhere.
	 */
	interface Props {
		/** The org's slug: only its own pages open in the shell's tabs. */
		org: string;
		onopen: (href: string, where: "here" | "tab" | "right") => void;
		oncopy: (href: string) => void;
	}

	let { org, onopen, oncopy }: Props = $props();

	// ui-state: the link the menu is about, and where it was opened
	let at = $state<{ href: string; el: HTMLElement; point: MenuPoint | null } | null>(null);

	function oncontextmenu(event: MouseEvent) {
		if (event.defaultPrevented) return;
		const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
		if (!link || link.closest("[contenteditable='true']")) return;
		const url = new URL(link.href, location.href);
		if (url.origin !== location.origin || !`${url.pathname}/`.startsWith(`/${org}/`)) return;
		const opened = contextMenuAt(event);
		if (opened) at = { href: `${url.pathname}${url.search}${url.hash}`, el: link, point: opened.point ?? null };
	}

	function open(where: "here" | "tab" | "right") {
		if (at) onopen(at.href, where);
		at = null;
	}
</script>

<svelte:window {oncontextmenu} />

{#if at}
	<Menu anchor={at.el} point={at.point} label="Link actions" class="p-ctx" data={{ "data-link-menu": "" }} onclose={() => (at = null)}>
		<MenuItem icon="arrow-right" onselect={() => open("here")}>Open</MenuItem>
		<MenuItem icon="plus" onselect={() => open("tab")}>Open in new tab</MenuItem>
		<MenuItem icon="columns-2" onselect={() => open("right")}>Open to the side</MenuItem>
		<MenuItem
			icon="external-link"
			onselect={() => {
				if (at) window.open(at.href, "_blank", "noopener");
				at = null;
			}}>Open in browser tab</MenuItem
		>
		<MenuDivider />
		<MenuItem
			icon="link"
			onselect={() => {
				if (at) oncopy(at.href);
				at = null;
			}}>Copy link</MenuItem
		>
	</Menu>
{/if}
