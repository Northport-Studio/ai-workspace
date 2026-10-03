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
		/** The action opens a menu (a `▾` after its label); `onaction` gets the button to hang it from. */
		menu?: boolean;
		/** Its menu is open. */
		expanded?: boolean;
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
	}

	let { actions, onaction, moreOpen = false }: Props = $props();

	const quick = $derived(actions.filter((a) => !a.overflow));
	const hasMore = $derived(actions.some((a) => a.overflow));
</script>

<div
	role="toolbar"
	aria-label="Block actions"
	data-nodrag="1"
	class="flex gap-[2px] whitespace-nowrap rounded-[9px] border border-line-3 bg-surface-4 p-[3px] leading-[normal] shadow-bar"
>
	{#each quick as action (action.id)}
		<button
			type="button"
			data-action={action.id}
			title={action.icon ? action.label : undefined}
			aria-label={action.icon ? action.label : undefined}
			aria-haspopup={action.menu ? "menu" : undefined}
			aria-expanded={action.menu ? (action.expanded ?? false) : undefined}
			class={cx(
				"flex items-center gap-[5px] rounded-[6px] border-none py-[5px] text-[11.5px] hover:bg-hover-3",
				action.icon ? "px-[7px]" : "px-[9px]",
				// The caret is decoration: generated, so it is not part of the button's text.
				action.menu && "after:text-[9px] after:text-fg-4 after:content-['▾']",
				action.expanded ? "bg-hover-3" : "bg-transparent",
				action.tone === "danger" ? "text-red-text" : "text-fg",
			)}
			onclick={(event) => onaction(action.id, event.currentTarget)}
		>
			{#if action.icon}<Icon name={action.icon} size={14} />{:else}{action.label}{/if}
		</button>
	{/each}
	{#if hasMore}
		<button
			type="button"
			data-action="more"
			title="More"
			aria-label="More actions"
			aria-haspopup="menu"
			aria-expanded={moreOpen}
			class={cx("flex items-center rounded-[6px] border-none px-[7px] py-[5px] text-fg hover:bg-hover-3", moreOpen ? "bg-hover-3" : "bg-transparent")}
			onclick={(event) => onaction("more", event.currentTarget)}
		>
			<Icon name="dots" size={14} />
		</button>
	{/if}
</div>
