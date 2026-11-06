<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	export interface SidebarCustomizeItem {
		id: string;
		label: string;
		icon: IconName;
		hidden: boolean;
		/** Always shown: it can be moved, not hidden. */
		fixed?: boolean;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import DialogFooter from "../controls/DialogFooter.svelte";
	import DialogHeader from "../controls/DialogHeader.svelte";
	import Icon from "../Icon.svelte";
	import Modal from "../Modal.svelte";
	import Toggle from "../Toggle.svelte";

	interface Props {
		items: SidebarCustomizeItem[];
		/** A row's toggle: `hidden` is the new state. */
		ontoggle: (id: string, hidden: boolean) => void;
		/** Moves a row one place up (`-1`) or down (`1`) among `ids`, the rows as listed. */
		onmove: (ids: string[], id: string, by: -1 | 1) => void;
		/** "Show all". */
		onreset: () => void;
		/** "Reset order": the panes and the folders back in their default order. Left out, there is no such button. */
		onresetorder?: () => void;
		/** The panes or the folders are in an order of the person's: "Reset order" can be pressed. */
		reordered?: boolean;
		onclose: () => void;
	}

	let { items, ontoggle, onmove, onreset, onresetorder, reordered = false, onclose }: Props = $props();

	const anyHidden = $derived(items.some((item) => item.hidden));
</script>

<!-- Which folders Resources shows, and in which order. Hiding one only removes its folder: its things still open by their address and show on the overview. -->
<Modal width={420} label="Customize sidebar" {onclose}>
	<DialogHeader title="Customize sidebar" description="Choose which folders Resources shows, and in which order. Panes and folders also move by dragging their headers in the sidebar. A hidden kind's things still open by their address and show on the overview." />
	<div class="flex flex-col gap-4 px-5 pb-4">
		<section class="flex flex-col gap-1" aria-label="Folders in Resources">
			<h3 class="m-0 text-small font-medium text-fg-muted">Folders in Resources</h3>
			{#each items as row, index (row.id)}
				<div class="flex items-center gap-3 py-1" data-customize-row={row.id}>
					<Icon name={row.icon} size={16} />
					<span class="min-w-0 flex-1 truncate text-body text-fg">{row.label}</span>
					<button type="button" class="grid size-6 place-items-center rounded text-fg-muted hover:bg-bg-hover disabled:opacity-30" aria-label={`Move ${row.label} up`} disabled={index === 0} onclick={() => onmove(items.map((r) => r.id), row.id, -1)}><Icon name="chevron-up" size={14} /></button>
					<button type="button" class="grid size-6 place-items-center rounded text-fg-muted hover:bg-bg-hover disabled:opacity-30" aria-label={`Move ${row.label} down`} disabled={index === items.length - 1} onclick={() => onmove(items.map((r) => r.id), row.id, 1)}><Icon name="chevron-down" size={14} /></button>
					{#if row.fixed}<span class="w-9 flex-none"></span>{:else}<Toggle label={`Show ${row.label}`} checked={!row.hidden} onchange={(shown) => ontoggle(row.id, !shown)} />{/if}
				</div>
			{/each}
		</section>
	</div>
	<DialogFooter>
		{#if onresetorder}<Button variant="secondary" size="md" disabled={!reordered} onclick={onresetorder}>Reset order</Button>{/if}
		<Button variant="secondary" size="md" disabled={!anyHidden} onclick={onreset}>Show all</Button>
		<Button variant="primary" size="md" onclick={onclose}>Done</Button>
	</DialogFooter>
</Modal>
