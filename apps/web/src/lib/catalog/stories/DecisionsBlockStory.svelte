<script lang="ts">
	import type { DecisionRow } from "@yard/shared/doc";
	import { DecisionsBlock } from "@yard/shared/ui";

	let { editable = true, sample = "Scale" }: { editable?: boolean; sample?: string } = $props();

	const SAMPLES: Record<string, DecisionRow[]> = {
		Scale: [
			{ key: "Users, year one", value: "Under 1,000, 50 at once", state: "you", why: "" },
			{ key: "Messages", value: "About 20,000 a day", state: "assumed", why: "From 40 active people" },
			{ key: "Grow to", value: "100k users without a rewrite", state: "open", why: "Asked in the chat" },
			{ key: "Kubernetes", value: "No, not below 10k concurrent", state: "limit", why: "Cost limit" },
		],
		Moderation: [
			{ key: "Roles", value: "Owner, moderator, member", state: "recommended", why: "Discord-style, fewest roles that work" },
			{ key: "Bans", value: "Per server, with a reason", state: "open", why: "" },
		],
		Empty: [],
	};

	// The story keeps the rows the block hands back, as the doc's node does.
	let rows = $state<DecisionRow[]>([]);
	$effect.pre(() => {
		rows = SAMPLES[sample] ?? [];
	});
</script>

<DecisionsBlock {rows} {editable} onchange={(next) => (rows = next)} />
