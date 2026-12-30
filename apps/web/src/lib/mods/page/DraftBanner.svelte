<script lang="ts">
	/*
	 * The draft line over every tab, as Pane's warning banner (`.p-banner.warning`): Draft, "Unpublished change to this
	 * mod.", who asked for it and what it says, that nothing runs until it is approved, and Discard / Edit by hand /
	 * Approve.
	 */
	import type { ModDraftDto } from "@yard/shared/contract";
	import { Badge, Button, Icon } from "@yard/shared/ui";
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

<div class="p-banner warning mod-draft-banner" role="status" data-mod-draft-banner={draft.id}>
	<Icon name="pencil" size="sm" class="p-i" />
	<Badge tone="warning">Draft</Badge>
	<p class="p-banner-text">
		<b>Unpublished change to this mod.</b>
		<span class="p-c2">{draft.byName ?? draft.by ?? "Someone"} asked: "{draft.summary}". Nothing runs until it is approved.{more ? ` ${plural(more, "more draft")} after it.` : ""}</span>
	</p>
	<div class="p-banner-actions">
		{#if onreview}<Button size="sm" variant="secondary" onclick={onreview}>See the change</Button>{/if}
		{#if canEdit}
			<Button size="sm" variant="ghost" loading={busy === `${draft.id}:reject`} onclick={() => ondecide("reject")}>Discard draft</Button>
			<Button size="sm" variant="secondary" href={editHref}>Edit by hand</Button>
			<Button size="sm" variant="primary" disabled={draft.problems.length > 0} loading={busy === `${draft.id}:approve`} onclick={() => ondecide("approve")}>Approve</Button>
		{/if}
	</div>
</div>

<style>
	.mod-draft-banner {
		flex-wrap: wrap;
	}
	.p-banner-text {
		margin: 0;
	}
	.p-banner-actions {
		flex-wrap: wrap;
	}
</style>
