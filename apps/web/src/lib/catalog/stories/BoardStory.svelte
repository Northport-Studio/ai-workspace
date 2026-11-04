<script lang="ts">
	import { BoardCard, BoardColumn, ReportPanel, type BoardCardItem, type ReportPanelTab } from "@yard/shared/ui";

	let { kind = "card", sample = "Plan", readOnly = false, accent = true, empty = false, reportState = "read" }: { kind?: string; sample?: string; readOnly?: boolean; accent?: boolean; empty?: boolean; reportState?: "read" | "loading" | "none" | "error" } = $props();

	const CARDS: Record<string, BoardCardItem> = {
		Decision: { id: "d", label: "Decision", icon: "question", title: "Move thumbnails to the CDN?", body: "Costs a little more, halves load time.", actions: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }, { id: "talk", label: "Talk it through", quiet: true }] },
		Plan: { id: "p", label: "New project", icon: "layers", title: "Share links for outside the team", movable: true, openable: true, list: { heading: "Plan, written already", lines: ["Signed links in atlas-api", "Share dialog in atlas", "Expiry and revoke, with tests"] }, actions: [{ id: "approve", label: "Approve plan" }, { id: "edit", label: "Edit plan" }, { id: "not", label: "Not now", quiet: true }] },
		Ready: { id: "r", label: "Ready to merge", icon: "merge", title: "Resumable uploads, 3 repositories", mono: "Into goal/big-assets", movable: true, openable: true, report: true, actions: [{ id: "merge", label: "Approve" }, { id: "report", label: "See report" }, { id: "back", label: "Send back", quiet: true }] },
		Working: { id: "w", label: "Project", icon: "layers", title: "Search index across libraries", body: "atlas-api, Claude working", movable: true, openable: true, report: true, actions: [] },
		"No account": { id: "n", label: "No account", icon: "alert", tone: "warn", title: "Retry budget across the SDK", body: "Nobody has an agent account available for this project.", movable: true, actions: [{ id: "connect", label: "Connect an account" }, { id: "try", label: "Try again" }, { id: "not", label: "Not now", quiet: true }] },
	};
	let tab = $state<ReportPanelTab>("report");
	const html = "<h3>What changed</h3><p>The grid fetched every thumbnail before showing anything. It now loads what is on screen.</p>";
</script>

{#if kind === "card"}
	<div class="w-full max-w-[340px]"><BoardCard card={CARDS[sample] ?? CARDS.Plan!} {readOnly} onopen={() => {}} /></div>
{:else if kind === "column"}
	<div class="flex w-full max-w-[340px]">
		<BoardColumn class="w-full" id="story" title={accent ? "For you to review" : "Done"} note={accent ? "4 of 8, then work pauses" : undefined} count={empty ? 0 : 2} {accent} empty={empty ? "Nothing here yet." : undefined}>
			{#if !empty}
				<BoardCard card={CARDS.Decision!} />
				<BoardCard card={CARDS.Ready!} onopen={() => {}} />
			{/if}
		</BoardColumn>
	</div>
{:else}
	<div class="flex h-[600px] w-full max-w-[500px]">
		<ReportPanel class="w-full" title="Library loads in 190 ms, was 420 ms" status={{ label: "Merged last night", tone: "ok" }} {tab} html={reportState === "read" ? html : null} {reportState} criteria="5 of 5 criteria" checks={[{ id: "1", label: "Grid with 5,000 assets", state: "passed" }, { id: "2", label: "End-to-end, all 86", state: "passed" }]} href="#" ontab={(next) => (tab = next)}>
			{#snippet changes()}<p class="m-0 text-small text-fg-muted">Its worktrees and files.</p>{/snippet}
			{#snippet chat()}<p class="m-0 text-small text-fg-muted">Its project's chat.</p>{/snippet}
		</ReportPanel>
	</div>
{/if}
