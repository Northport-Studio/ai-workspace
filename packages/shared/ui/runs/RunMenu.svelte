<script lang="ts" module>
	/** What a run's ⋯ menu can do: each row shows when its callback is given. */
	export interface RunMenuActions {
		/** "Retry failed step": only offered when the run failed. */
		onretry?: () => void;
		/** "Show changes": the run's diff. */
		onchanges?: () => void;
		/** "Open logs". */
		onlogs?: () => void;
		/** "Run elsewhere…": pick another machine. */
		onelsewhere?: () => void;
		/** "Move to local": continue on the person's own machine. */
		onlocal?: () => void;
		/** "Cancel run": only while it runs or waits. */
		oncancel?: () => void;
	}
</script>

<script lang="ts">
	// A run's ⋯ menu (Pane's `m-run`): Retry failed step, Show changes, Open logs, Run elsewhere, Move to local and,
	// apart, Cancel run. One menu for every run card (the turn's in a conversation, an item's). Stateless.
	import Icon from "../Icon.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuDivider from "../controls/MenuDivider.svelte";
	import MenuItem from "../controls/MenuItem.svelte";

	interface Props extends RunMenuActions {
		status: "running" | "done" | "failed" | "waiting";
		/** The run's name, for the button's label. */
		title?: string;
		/** The design system's sheets: drawn open. */
		open?: boolean;
	}

	let { status, title = "run", onretry, onchanges, onlogs, onelsewhere, onlocal, oncancel, open = $bindable(false) }: Props = $props();

	// ui-state: the button the menu hangs off.
	let anchor = $state<HTMLButtonElement | null>(null);
	const live = $derived(status === "running" || status === "waiting");
	const retry = $derived(status === "failed" ? onretry : undefined);
	const cancel = $derived(live ? oncancel : undefined);
	const any = $derived(!!(retry || onchanges || onlogs || onelsewhere || onlocal || cancel));
	const pick = (fn: () => void) => () => {
		open = false;
		fn();
	};
</script>

{#if any}
	<button bind:this={anchor} type="button" class="p-ib sm" aria-label="More for {title}" aria-haspopup="menu" aria-expanded={open} data-run-menu onclick={() => (open = !open)}
		><Icon name="ellipsis" class="p-i" /></button
	>
	{#if open && anchor}
		<Menu {anchor} placement="bottom-end" label="Run options" onclose={() => (open = false)}>
			{#if retry}<MenuItem icon="rotate-ccw" onselect={pick(retry)}>Retry failed step</MenuItem>{/if}
			{#if onchanges}<MenuItem icon="file-diff" onselect={pick(onchanges)}>Show changes</MenuItem>{/if}
			{#if onlogs}<MenuItem icon="terminal" onselect={pick(onlogs)}>Open logs</MenuItem>{/if}
			{#if onelsewhere && live}<MenuItem icon="server" onselect={pick(onelsewhere)}>Run elsewhere…</MenuItem>{/if}
			{#if onlocal && live}<MenuItem icon="monitor" onselect={pick(onlocal)}>Move to local</MenuItem>{/if}
			{#if cancel}
				{#if retry || onchanges || onlogs || onelsewhere || onlocal}<MenuDivider />{/if}
				<MenuItem icon="circle-stop" tone="danger" onselect={pick(cancel)}>Cancel run</MenuItem>
			{/if}
		</Menu>
	{/if}
{/if}
