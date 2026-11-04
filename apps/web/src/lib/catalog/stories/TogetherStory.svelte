<script lang="ts">
	import { AgentMessageCard, FindingsTable, SecondOpinionCard, StepsCard, type StepsCardStep } from "@yard/shared/ui";

	let { kind }: { kind: "AgentMessageCard" | "SecondOpinionCard" | "StepsCard" | "FindingsTable" } = $props();
	let steps = $state<StepsCardStep[]>([
		{ id: "a", title: "Check the routes for races", task: "Check the routes", agent: "Opus", state: "proposed", chatId: null },
		{ id: "b", title: "Check the client's retries", task: "Check the retries", agent: "Codex", state: "proposed", chatId: null },
		{ id: "c", title: "Weigh the findings", task: "Give a verdict on each", agent: "Opus", after: ["a", "b"], state: "proposed", chatId: null },
	]);
	const agents = [{ value: "", label: "By the rule" }, { value: "Opus", label: "Opus" }, { value: "Codex", label: "Codex" }];
</script>

<div class="w-[640px] max-w-full">
	{#if kind === "AgentMessageCard"}
		<AgentMessageCard from={{ provider: "claude", name: "Opus" }} to={{ provider: "codex", name: "Astra" }}>
			<p class="m-0 text-body text-fg">Keep the bar where it was and mark the resumed part.</p>
		</AgentMessageCard>
	{:else if kind === "SecondOpinionCard"}
		<SecondOpinionCard agent={{ provider: "codex", name: "Codex" }} first="Claude" state="answered" onsend={() => {}} onfollowup={() => {}} ondismiss={() => {}}>
			<p class="m-0 text-body text-fg">The offset is stored after the chunk is written.</p>
		</SecondOpinionCard>
	{:else if kind === "StepsCard"}
		<StepsCard {steps} {agents} canEdit onchange={(next) => (steps = next)} onstart={() => {}} />
	{:else}
		<FindingsTable summary="3 agents looked on their own" threads={3} onthreads={() => {}} onfix={() => {}} findings={[{ finding: "A crash re-sends a chunk", by: [{ provider: "claude", name: "Opus" }, { provider: "codex", name: "Codex" }], verdict: "confirmed", where: "uploads.ts:41", note: "Reproduced with a killed process" }, { finding: "Retry can loop on a 413", by: [{ provider: "grok", name: "Grok" }], verdict: "rejected", where: "retry.ts:22", note: "The caller caps attempts at 5" }, { finding: "Offset read is not transactional", by: [{ provider: "claude", name: "Opus" }], verdict: "unsure", where: "store.ts:90" }]} />
	{/if}
</div>
