<script lang="ts">
	/*
	 * The draft line over every tab, as the prototype's `mod-change`: Draft, "Unpublished change to this mod.", who
	 * asked for it and what it says, that nothing runs until it is approved, and Discard / Edit by hand / Approve.
	 */
	import type { ModDraftDto } from "@yard/shared/contract";
	import { Button, Tag } from "@yard/shared/ui";
	import { plural } from "@yard/shared";

	interface Props {
		draft: ModDraftDto;
		/** More open drafts than this one. */
		more: number;
		canEdit: boolean;
		busy: string | null;
		/** `…/mods/<id>/edit`. */
		editHref: string;
		/** On another tab: a link to Overview, where its change is. */
		onreview?: () => void;
		ondecide: (decision: "approve" | "reject") => void;
	}
	let { draft, more, canEdit, busy, editHref, onreview, ondecide }: Props = $props();
</script>

<div class="flex flex-wrap items-center gap-3 rounded-card border border-warn bg-warn-bg px-4 py-3 text-(length:--text-sm)/(--lh)" data-mod-draft-banner={draft.id}>
	<Tag>Draft</Tag>
	<p class="m-0 min-w-0 flex-1">
		<span class="font-semibold">Unpublished change to this mod.</span>
		<span class="text-(--text-2)">{draft.byName ?? draft.by ?? "Someone"} asked: "{draft.summary}". Nothing runs until it is approved.{more ? ` ${plural(more, "more draft")} after it.` : ""}</span>
	</p>
	<div class="flex flex-wrap gap-2">
		{#if onreview}<Button size="sm" variant="secondary" onclick={onreview}>See the change</Button>{/if}
		{#if canEdit}
			<Button size="sm" variant="ghost" loading={busy === `${draft.id}:reject`} onclick={() => ondecide("reject")}>Discard draft</Button>
			<Button size="sm" variant="secondary" href={editHref}>Edit by hand</Button>
			<Button size="sm" variant="primary" disabled={draft.problems.length > 0} loading={busy === `${draft.id}:approve`} onclick={() => ondecide("approve")}>Approve</Button>
		{/if}
	</div>
</div>
