<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One open document. */
	export interface DocTab {
		id: string;
		title: string;
		icon?: IconName;
		/** Unsaved changes: a dot that turns into the close button under the pointer; the label says "unsaved". */
		dirty?: boolean;
		/** Pinned: a pin in place of the close button. */
		pinned?: boolean;
		/** The agent working in it: its mark (`{ label, bg, fg }` from the agent catalog) before the title. */
		agent?: { label: string; bg: string; fg?: string; name?: string };
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";
	import Icon from "../Icon.svelte";
	import { docTabAction, focusTabAt } from "./keys.ts";

	/*
	 * Pane's DocTabs (`.p-doctabs > .p-doctab`): open files and documents above an editor. A tablist: Ctrl+Tab and
	 * Ctrl+Shift+Tab go to the next and previous tab, Mod+W closes the active one, Mod+Shift+P pins it, Delete closes
	 * the focused one and the arrows move focus. The close and unpin buttons are for the pointer: out of the tab order,
	 * the keyboard has Delete (said in `aria-keyshortcuts`), so they are not buttons (a control inside a tab is a
	 * nested one). The tablist is the tabs alone: `trailing` sits beside it, in the bar. Presentational: the caller
	 * keeps the list and the choice.
	 */
	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "children" | "onselect" | "onclose" | "onkeydown"> {
		tabs: DocTab[];
		active: string;
		closable?: boolean;
		label?: string;
		onselect?: (id: string) => void;
		onclose?: (id: string) => void;
		onpin?: (id: string) => void;
		/** After the tabs, at the end: split, more. */
		trailing?: Snippet;
	}

	let { tabs, active, closable = true, label = "Open documents", onselect, onclose, onpin, trailing, class: klass, ...rest }: Props = $props();

	function onkeydown(event: KeyboardEvent) {
		const ids = tabs.map((t) => t.id);
		const focused = (document.activeElement as HTMLElement | null)?.dataset.docTab ?? active;
		const action = docTabAction(event, ids, active, focused, closable);
		if (!action) return;
		event.preventDefault();
		if (action.kind === "select") {
			onselect?.(action.id);
			focusTabAt(event.currentTarget as Element, ids.indexOf(action.id));
		} else if (action.kind === "focus") focusTabAt(event.currentTarget as Element, ids.indexOf(action.id));
		else if (action.kind === "close") onclose?.(action.id);
		else onpin?.(action.id);
	}
</script>

<div {...rest} class={["p-doctabs", klass]}>
	<div class="p-doctabs-list" role="tablist" aria-label={label} tabindex="-1" {onkeydown}>
	{#each tabs as tab (tab.id)}
		<div
			class="p-doctab"
			role="tab"
			data-doc-tab={tab.id}
			aria-selected={tab.id === active}
			aria-label={tab.dirty ? `${tab.title}, unsaved` : undefined}
			aria-keyshortcuts={closable && !tab.pinned ? "Delete" : undefined}
			tabindex={tab.id === active ? 0 : -1}
			title={tab.title}
			onclick={() => onselect?.(tab.id)}
			onkeydown={(e) => {
				// Manual activation: arrows move focus (on the list), Enter or Space opens the focused tab.
				if (e.key === "Enter" || e.key === " ") (e.preventDefault(), onselect?.(tab.id));
			}}
		>
			{#if tab.agent}<span class="p-avatar agent sm" style:--ag-bg={tab.agent.bg} style:--ag-fg={tab.agent.fg} title={tab.agent.name} aria-hidden="true">{tab.agent.label}</span>{:else if tab.icon}<Icon name={tab.icon} class="p-i sm" />{/if}
			<span class="truncate">{tab.title}</span>
			{#if tab.pinned}
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
				<span class="p-ib pin" aria-hidden="true" title="Unpin {tab.title}" onclick={(e) => (e.stopPropagation(), onpin?.(tab.id))}><Icon name="pin" class="p-i xs" /></span>
			{:else if closable}
				{#if tab.dirty}<span class="p-moddot" aria-hidden="true"></span>{/if}
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
				<span class="p-ib" aria-hidden="true" title="Close {tab.title}" onclick={(e) => (e.stopPropagation(), onclose?.(tab.id))}><Icon name="x" class="p-i xs" /></span>
			{/if}
		</div>
	{/each}
	</div>
	{#if trailing}<span class="p-right">{@render trailing()}</span>{/if}
</div>

<style>
	/* The tabs lay out in the bar as if the list were not there. */
	.p-doctabs-list {
		display: contents;
	}
	.p-right {
		margin-left: auto;
		display: flex;
		align-items: center;
		gap: var(--s0);
		padding: 0 var(--s1);
	}
	/* A pinned tab always shows its pin; a close button shows under the pointer or on the active tab (Pane). */
	.p-doctab .p-ib.pin {
		opacity: 1;
	}
</style>
