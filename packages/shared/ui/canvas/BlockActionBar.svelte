<script lang="ts" module>
	export interface BlockAction {
		id: string;
		label: string;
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

	interface Props {
		actions: BlockAction[];
		/** `anchor` is the button that was pressed, for an action that opens a menu. */
		onaction: (id: string, anchor: HTMLElement) => void;
	}

	let { actions, onaction }: Props = $props();
</script>

<div
	role="toolbar"
	aria-label="Block actions"
	data-nodrag="1"
	class="flex gap-[2px] whitespace-nowrap rounded-[9px] border border-line-3 bg-surface-4 p-[3px] leading-[normal] shadow-bar"
>
	{#each actions as action (action.id)}
		<button
			type="button"
			data-action={action.id}
			aria-haspopup={action.menu ? "menu" : undefined}
			aria-expanded={action.menu ? (action.expanded ?? false) : undefined}
			class={cx(
				"flex items-center gap-[5px] rounded-[6px] border-none px-[9px] py-[5px] text-[11.5px] hover:bg-hover-3",
				// The caret is decoration: generated, so it is not part of the button's text.
				action.menu && "after:text-[9px] after:text-fg-4 after:content-['▾']",
				action.expanded ? "bg-hover-3" : "bg-transparent",
				action.tone === "danger" ? "text-red-text" : "text-fg",
			)}
			onclick={(event) => onaction(action.id, event.currentTarget)}
		>
			{action.label}
		</button>
	{/each}
</div>
