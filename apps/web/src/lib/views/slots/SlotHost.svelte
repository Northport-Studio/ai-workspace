<script lang="ts">
	/**
	 * A view slot's host in the new shell (plan O34 §2.9): the mods' views for `slot` in the project they belong to,
	 * drawn from the registry the route passes (`viewRegistry`); `open` follows a view's link. Draws nothing while the
	 * slot has no view, so a page can put one where the slot goes without a check of its own.
	 *
	 *   <SlotHost registry={viewRegistry} slot="chat.card" workspaceId={c.workspaceId} context={{ entity: c }} open={follow} />
	 */
	import type { ViewSlot as Slot } from "@yard/shared/view";
	import type { ViewContext } from "../data.svelte.ts";
	import type { ViewRegistry } from "../registry.svelte.ts";
	import ViewSlot from "../ViewSlot.svelte";

	interface Props {
		registry: ViewRegistry;
		slot: Slot;
		/** The project (workspace) the views read from; none draws nothing. */
		workspaceId: string | null;
		context?: ViewContext;
		/** Only this view (a tab picked by key). */
		only?: string;
		fill?: boolean;
		theme?: "light" | "dark";
		/** A view's link or object: `{ href }` is an address in the app. */
		open: (ref: unknown) => void;
	}

	let { registry, slot, workspaceId, context = {}, only, fill = false, theme = "light", open }: Props = $props();

	const shown = $derived(registry.forSlot(slot).some((v) => !only || v.key === only));
</script>

{#if workspaceId && shown}
	<div class="slot-host" data-slot={slot}>
		<ViewSlot {registry} {workspaceId} {slot} {context} {only} {fill} {theme} {open} />
	</div>
{/if}

<style>
	.slot-host {
		display: contents;
	}
</style>
