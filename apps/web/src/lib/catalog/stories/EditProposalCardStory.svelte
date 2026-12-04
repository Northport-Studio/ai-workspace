<script lang="ts">
	import { EditProposalCard } from "@yard/shared/ui";

	type State = "proposed" | "accepted" | "applied" | "undone";
	interface Props {
		state?: State;
		/** One edit, or a request's three sections. */
		batch?: boolean;
		canEdit?: boolean;
	}

	let { state = "proposed", batch = false, canEdit = true }: Props = $props();
	const edits = $derived(
		batch
			? [
					{ id: "ded_1", before: "", after: "## Research", state },
					{ id: "ded_2", before: "", after: "## Repo audit", state },
					{ id: "ded_3", before: "", after: "## Concepts and sources", state },
				]
			: [{ id: "ded_1", before: "about 200 MB", after: "about 180 MB, measured over 30 days", state }],
	);
</script>

<div class="w-[420px] max-w-full">
	<EditProposalCard doc="this doc" {edits} {canEdit} />
</div>
