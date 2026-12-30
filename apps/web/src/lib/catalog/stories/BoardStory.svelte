<script lang="ts">
	import { BoardCard, BoardColumn, PlanChangeCard, ReportPanel, type BoardCardItem, type ReportPanelTab } from "@yard/shared/ui";

	let { kind = "card", sample = "Plan", readOnly = false, accent = true, empty = false, reportState = "read" }: { kind?: string; sample?: string; readOnly?: boolean; accent?: boolean; empty?: boolean; reportState?: "read" | "loading" | "none" | "error" } = $props();

	const CARDS: Record<string, BoardCardItem> = {
		Decision: { id: "d", label: "Decision", icon: "circle-alert", title: "Grow to 100k users without a rewrite?", body: "Asked in the chat at 9:12", actions: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }, { id: "talk", label: "Talk it through" }] },
		Urgent: { id: "u", label: "Decision", icon: "circle-alert", tone: "urgent", title: "Grow to 100k users without a rewrite?", body: "Asked in the chat at 9:12", actions: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }, { id: "talk", label: "Talk it through" }] },
		Plan: { id: "p", label: "Plan", icon: "sticky-note", title: "Foundation", body: "Rooms, messages and sign-in. Read the plan before it starts.", movable: true, openable: true, actions: [{ id: "approve", label: "Approve plan" }, { id: "edit", label: "Edit" }, { id: "not", label: "Later" }] },
		Ready: { id: "r", label: "Review", icon: "eye", title: "Text chat", body: "7 files, tests pass", mono: "Into goal/discord", movable: true, openable: true, report: true, actions: [{ id: "merge", label: "Approve" }, { id: "report", label: "See report" }, { id: "back", label: "Send back" }] },
		Working: { id: "w", label: "Project", icon: "layers", title: "Presence", agent: "claude", body: "Claude working, 2 of 4 met", movable: true, openable: true, actions: [] },
		Done: { id: "m", label: "Merged", icon: "circle-check", title: "Accounts", body: "Oct 30", openable: true, actions: [] },
		"No account": { id: "n", label: "No account", icon: "circle-alert", tone: "warn", title: "Retry budget across the SDK", body: "Nobody has an agent account available for this project.", movable: true, actions: [{ id: "connect", label: "Connect an account" }, { id: "try", label: "Try again" }, { id: "not", label: "Not now", quiet: true }] },
	};
	let tab = $state<ReportPanelTab>("report");
	let undone = $state(false);
	$effect.pre(() => {
		undone = sample === "Undone";
	});
	const html = "<h3>What changed</h3><p>The grid fetched every thumbnail before showing anything. It now loads what is on screen.</p>";
</script>

{#if kind === "card"}
	<div class="w-full max-w-[340px]"><BoardCard card={CARDS[sample] ?? CARDS.Plan!} {readOnly} onopen={() => {}} /></div>
{:else if kind === "column"}
	<div class="flex w-full max-w-[340px]">
		<BoardColumn class="w-full" id="story" title={accent ? "For you" : "Done"} icon={accent ? "alert" : "check-circle"} tone={accent ? "warn" : "ok"} note={accent ? "2 of 8, then work pauses" : undefined} count={empty ? 0 : 2} empty={empty ? "Nothing here yet." : undefined}>
			{#if !empty && accent}
				<BoardCard card={CARDS.Decision!} />
				<BoardCard card={CARDS.Ready!} onopen={() => {}} />
			{:else if !empty}
				<BoardCard card={CARDS.Done!} onopen={() => {}} />
				<BoardCard card={{ ...CARDS.Done!, id: "m2", title: "Workspace shell", body: "Oct 29" }} onopen={() => {}} />
			{/if}
		</BoardColumn>
	</div>
{:else if kind === "plan-change"}
	<div class="w-full max-w-[340px]">
		<PlanChangeCard
			lines={[
				{ op: "+", text: "Project: Threads beside a channel (3 criteria)" },
				{ op: "+", text: "Decision: a thread is a channel with a parent message" },
				{ op: "~", text: "Voice rooms start about half a day later" },
			]}
			{undone}
			onundo={() => (undone = true)}
		/>
	</div>
{:else}
	<div class="flex h-[600px] w-full max-w-[500px]">
		<ReportPanel class="w-full" title="Library loads in 190 ms, was 420 ms" status={{ label: "Merged last night", tone: "ok" }} {tab} html={reportState === "read" ? html : null} {reportState} criteria="5 of 5 criteria" checks={[{ id: "1", label: "Grid with 5,000 assets", state: "passed" }, { id: "2", label: "End-to-end, all 86", state: "passed" }]} href="#" ontab={(next) => (tab = next)}>
			{#snippet changes()}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Its worktrees and files.</p>{/snippet}
			{#snippet chat()}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Its project's chat.</p>{/snippet}
		</ReportPanel>
	</div>
{/if}
