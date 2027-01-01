<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	export interface BlockAction {
		id: string;
		label: string;
		/** Shown as this icon, with the label as its tooltip and accessible name. */
		icon?: IconName;
		/** Not in the bar itself: listed in its "…" menu. */
		overflow?: boolean;
		/** `danger` is the red destructive entry (Delete). */
		tone?: "default" | "danger";
		/** The action opens a menu (a caret after its label); `onaction` gets the button to hang it from. */
		menu?: boolean;
		/** Its menu is open. */
		expanded?: boolean;
		/** After the "…" button, at the end of the bar (a frame's Make a spec). */
		trailing?: boolean;
		/** In the block's menu: listed under this heading (`This canvas`, `On GitHub`), before the entries without one. */
		section?: string;
		/** In the block's menu: muted text on the right of the entry (`main`, `2h old`); `warn` in the warning tone. */
		hint?: string;
		hintTone?: "plain" | "warn";
		/** The hint is a name in code (a branch): set in the mono face. */
		hintMono?: boolean;
		/** In the block's menu: shown but not chosen (information only, or not allowed right now). */
		disabled?: boolean;
		/** In the block's menu: choosing it swaps the menu for a panel of its own (a chevron after it). */
		submenu?: boolean;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		actions: BlockAction[];
		/** `anchor` is the button that was pressed, for an action that opens a menu. The "…" button sends `more`. */
		onaction: (id: string, anchor: HTMLElement) => void;
		/** The "…" menu is open. */
		moreOpen?: boolean;
		/** What the bar is for, before its buttons: a frame's name and how many blocks it holds. */
		label?: string;
	}

	let { actions, onaction, moreOpen = false, label }: Props = $props();

	const quick = $derived(actions.filter((a) => !a.overflow && !a.trailing));
	const trailing = $derived(actions.filter((a) => !a.overflow && a.trailing));
	const hasMore = $derived(actions.some((a) => a.overflow));
</script>

{#snippet button(action: BlockAction)}
	<button
		type="button"
		data-action={action.id}
		title={action.icon ? action.label : undefined}
		aria-label={action.icon ? action.label : undefined}
		aria-haspopup={action.menu ? "menu" : undefined}
		aria-expanded={action.menu ? (action.expanded ?? false) : undefined}
		class={cx(
			"flex h-8 min-w-8 items-center justify-center gap-1 rounded-(--r-2) border-none text-(length:--text-sm)/(--lh) font-medium transition-colors duration-150 hover:bg-(--hover)",
			action.icon ? "px-2" : "px-2.5",
			action.expanded ? "bg-(--press)" : "bg-transparent",
			action.tone === "danger" ? "text-danger-text" : "text-fg",
		)}
		onclick={(event) => onaction(action.id, event.currentTarget)}
	>
		{#if action.icon}<Icon name={action.icon} size={16} />{:else}{action.label}{/if}
		{#if action.menu}<Icon name="chevron-down" size={14} class="flex-none text-(--text-2)" />{/if}
	</button>
{/snippet}

<div
	role="toolbar"
	aria-label="Block actions"
	data-nodrag="1"
	class="flex gap-0.5 whitespace-nowrap rounded-(--r-3) border border-line bg-(--panel) p-1 shadow-overlay"
>
	{#if label}<span class="flex h-8 max-w-[240px] items-center truncate px-2 text-(length:--text-sm)/(--lh) font-medium text-fg" data-action-label>{label}</span>{/if}
	{#each quick as action (action.id)}
		{@render button(action)}
	{/each}
	{#if hasMore}
		<button
			type="button"
			data-action="more"
			title="More"
			aria-label="More actions"
			aria-haspopup="menu"
			aria-expanded={moreOpen}
			class={cx("flex h-8 w-8 items-center justify-center rounded-(--r-2) border-none text-fg transition-colors duration-150 hover:bg-(--hover)", moreOpen ? "bg-(--press)" : "bg-transparent")}
			onclick={(event) => onaction("more", event.currentTarget)}
		>
			<Icon name="ellipsis" size={16} />
		</button>
	{/if}
	{#each trailing as action (action.id)}
		{@render button(action)}
	{/each}
</div>
