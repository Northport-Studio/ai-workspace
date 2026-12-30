<script lang="ts">
	import { rangeOfChoice, rangeSize, DEFAULT_RANGE, type ConversationRange as Range, type ConversationRangeKind } from "@yard/shared/entity";
	import { ConversationRange, type RangeOption } from "@yard/shared/ui";

	let { choice = "recent", loading = false, editing = false }: { choice?: string; loading?: boolean; editing?: boolean } = $props();

	const NOW = new Date("2026-12-04T15:00:00");
	const at = (day: number, hour: number, minute: number) => new Date(2026, 11, day, hour, minute).toISOString();
	const MESSAGES: RangeOption[] = [
		{ id: "m1", seq: 1, threadRootId: null, createdAt: at(2, 10, 4), author: "Mia Chen", text: "Kicking off the onboarding redesign: brief is in Docs", replies: 2 },
		{ id: "m2", seq: 4, threadRootId: null, createdAt: at(3, 9, 30), author: "Alex Kim", text: "First pass at the welcome screen, three options", replies: 5 },
		{ id: "m3", seq: 10, threadRootId: null, createdAt: at(3, 16, 12), author: "Sam Ruiz", text: "Option B reads best on a phone", replies: 0 },
		{ id: "m4", seq: 11, threadRootId: null, createdAt: at(4, 9, 2), author: "Mia Chen", text: "Going with B. Copy still needs a pass", replies: 3 },
		{ id: "m5", seq: 15, threadRootId: null, createdAt: at(4, 11, 40), author: "Alex Kim", text: "Copy pass done, see the doc", replies: 0 },
		{ id: "m6", seq: 16, threadRootId: null, createdAt: at(4, 14, 18), author: "Sam Ruiz", text: "Shipping behind the flag on Monday", replies: 1 },
	];

	let range = $state<Range>(DEFAULT_RANGE);
	$effect(() => {
		range = rangeOfChoice(choice as ConversationRangeKind, MESSAGES, DEFAULT_RANGE, NOW);
	});
	const size = $derived(rangeSize(MESSAGES, range, NOW).messages);
	let said = $state("");
</script>

<div class="flex flex-col gap-2">
	<ConversationRange name="#onboarding" {range} messages={MESSAGES} {size} {loading} {editing} now={NOW} onchange={(next) => (range = next)} onadd={() => (said = "Added")} oncancel={() => (said = "Cancelled")} onchooseinchat={() => (said = "Choosing in the chat")} />
	{#if said}<p class="text-(length:--text-sm)/(--lh) text-(--text-2)">{said}</p>{/if}
</div>
