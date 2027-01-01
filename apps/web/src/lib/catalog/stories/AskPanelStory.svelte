<script lang="ts">
	import { AskPanel, LookingAtRow, agentMarkFor, type AgentAccountChoice, type AskLine, type LookingAtChip } from "@yard/shared/ui";

	/**
	 * The Ask panel (W39): what it is looking at, the question and the answer (with the objects it names, the run it
	 * started and its buttons), Open in Chat, the model picker and Close. `agentpanel`: a run's agent panel.
	 */
	let { part = "panel", answered = true, variant = "ask" }: { part?: "panel" | "row"; answered?: boolean; variant?: "ask" | "agentpanel" } = $props();

	const accounts: AgentAccountChoice[] = [
		{ agent: "claude", account: "Work" },
		{ agent: "codex", account: "Work" },
	];
	// ui-state: the story's picked agent
	let value = $state<AgentAccountChoice>(accounts[0]!);

	// ui-state: the story's chips as they are dropped and restored
	let chips = $state<LookingAtChip[]>([
		{ ref: "item:ENG-12", label: "ENG-12", id: "ENG-12" },
		{ ref: "file:docs/plan.md", label: "plan.md" },
	]);
	const drop = (ref: string) => (chips = chips.map((c) => (c.ref === ref ? { ...c, dropped: true } : c)));
	const restore = (ref: string) => (chips = chips.map((c) => (c.ref === ref ? { ...c, dropped: false } : c)));
	const lines: AskLine[] = $derived(
		answered
			? [
					{ id: "1", agent: false, who: "Ada Lind", text: "What is left on this?" },
					{
						id: "2",
						agent: true,
						who: "Claude",
						text: "Two things: the retry test and the docs note. I started on the test.",
						chips: [
							{ type: "file", title: "retry.test.ts" },
							{ type: "paragraph", title: "plan.md ¶ Docs" },
						],
						runs: [
							{
								agent: agentMarkFor("claude"),
								title: "Fix the retry test",
								status: "running",
								sub: "Run #14 · 2 research docs used",
								href: "#run-14",
								research: [
									{ id: "res-1", title: "Retry with backoff", href: "#res-1", label: "Topic · v3" },
									{ id: "res-2", title: "Flaky test triage", href: "#res-2", label: "Overview · v1" },
								],
							},
						],
						actions: [
							{ label: "Make item", icon: "circle-dot", onclick: () => {} },
							{ label: "Open diff", icon: "git-compare", primary: true, onclick: () => {} },
						],
					},
				]
			: [],
	);
</script>

{#if part === "row"}
	<div style="width: 380px">
		<LookingAtRow {chips} ondrop={drop} onrestore={restore} />
	</div>
{:else}
	<!-- The panel as it sits in the right panel: its own ground and edge, the composer at the bottom. -->
	<div style="width: 380px; height: 560px; display: flex; flex-direction: column; background: var(--bg); border: 1px solid var(--line); border-radius: var(--r-3); overflow: hidden">
		<AskPanel
			agent={value.agent}
			{chips}
			{lines}
			canOpen={answered}
			ondrop={drop}
			onrestore={restore}
			{variant}
			subtitle={variant === "agentpanel" ? "Run 14 · Fix the retry test" : "About ENG-12"}
			model={{ value, accounts, onchange: (v) => (value = v), onconnect: () => {} }}
			onclose={() => {}}
		/>
	</div>
{/if}
