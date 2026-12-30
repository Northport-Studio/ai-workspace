<script lang="ts">
	import { AgentMessageCard, FindingsTable, RemoteSessionCard, SecondOpinionCard, StepsCard, type RemoteSessionState, type StepsCardStep } from "@yard/shared/ui";

	let { kind, phase = "running" }: { kind: "AgentMessageCard" | "SecondOpinionCard" | "RemoteSessionCard" | "StepsCard" | "FindingsTable"; phase?: RemoteSessionState } = $props();
	let remoteOpen = $state(false);
	const remote = $derived({
		title: "Run the Android tests on the emulator",
		agent: "Opus",
		computer: "studio-mac",
		folder: phase === "starting" ? null : "/home/yard/sessions/7f3c2a90-1d4e-4b8a-9c11-0a2b3c4d5e6f",
		state: phase,
		text: phase === "starting" ? "" : "The emulator is up. Running the instrumented tests for the uploads module now.",
		steps: phase === "starting" ? [] : [
			{ label: "git status", done: true, ok: true },
			{ label: "./gradlew connectedDebugAndroidTest", done: phase !== "running", ok: phase !== "failed" },
		],
		output: phase === "starting" ? [] : ["> Task :app:connectedDebugAndroidTest", "UploadsTest > resumesAfterCrash PASSED", "UploadsTest > retriesOn413 PASSED"],
		summary: phase === "done" ? "All 42 instrumented tests pass. The changes are in its folder, on the branch yard-session." : phase === "failed" ? "The emulator did not boot within 5 minutes." : phase === "stopped" ? "Stopped." : null,
	});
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
			<p class="m-0 text-(length:--text-md)/(--lh) text-fg">Keep the bar where it was and mark the resumed part.</p>
		</AgentMessageCard>
	{:else if kind === "SecondOpinionCard"}
		<SecondOpinionCard agent={{ provider: "codex", name: "Codex" }} first="Claude" state="answered" onsend={() => {}} onfollowup={() => {}} ondismiss={() => {}}>
			<p class="m-0 text-(length:--text-md)/(--lh) text-fg">The offset is stored after the chunk is written.</p>
		</SecondOpinionCard>
	{:else if kind === "RemoteSessionCard"}
		<RemoteSessionCard session={remote} expanded={remoteOpen} ontoggle={() => (remoteOpen = !remoteOpen)} onstop={() => {}} onopen={() => {}} />
	{:else if kind === "StepsCard"}
		<StepsCard {steps} {agents} canEdit onchange={(next) => (steps = next)} onstart={() => {}} />
	{:else}
		<FindingsTable summary="3 agents looked on their own" threads={3} onthreads={() => {}} onfix={() => {}} findings={[{ finding: "A crash re-sends a chunk", by: [{ provider: "claude", name: "Opus" }, { provider: "codex", name: "Codex" }], verdict: "confirmed", where: "uploads.ts:41", note: "Reproduced with a killed process" }, { finding: "Retry can loop on a 413", by: [{ provider: "grok", name: "Grok" }], verdict: "rejected", where: "retry.ts:22", note: "The caller caps attempts at 5" }, { finding: "Offset read is not transactional", by: [{ provider: "claude", name: "Opus" }], verdict: "unsure", where: "store.ts:90" }]} />
	{/if}
</div>
