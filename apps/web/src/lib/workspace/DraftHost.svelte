<script lang="ts">
	/* The draft over whatever is being read: the bar, and under it the step it is on. Everything comes from `DraftSystem`. */
	import { DraftBar, DraftCollect, DraftSetup, GoalAutonomy, RuleCard, specFirstLine, type RuleCardAgent } from "@yard/shared/ui";
	import BranchChoicePopover from "#lib/container/BranchChoicePopover.svelte";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import type { DraftSystem } from "./draft.svelte.ts";

	interface Props {
		draft: DraftSystem;
		dropping?: boolean;
	}

	let { draft, dropping = false }: Props = $props();
	const session = $derived(draft.session);
	const sources = $derived(sourcesOf(session.workspace!.id));
	$effect(() => sources.use());
	const crew = $derived(draft.crew);
	const STARTS = [
		{ value: "direct", label: "Project" },
		{ value: "spec", label: "Spec first" },
		{ value: "goal", label: "Goal" },
		{ value: "prototype", label: "Screens" },
	];
	const LINES: Record<string, string> = { direct: specFirstLine(false), spec: specFirstLine(true), goal: "A goal is a list of projects, on a board.", prototype: "Screens first: nothing in a repository changes until you say so." };
	const allAgents = $derived<RuleCardAgent[]>(crew.agents.filter((agent) => agent.enabled).map((agent) => ({ id: agent.id, provider: agent.provider, label: agent.model ? `${agent.name}, ${agent.model}` : agent.name })));
	const ruleRows = $derived(crew.rules.map((rule) => ({ id: rule.id, name: rule.name, agents: crew.agentsOf(draft.ruleOf(rule)).map((agent) => ({ id: agent.id, provider: agent.provider, label: agent.label })) })));
	const directory = $derived(`${draft.slug}/`);
	const name = $derived(draft.title);
</script>

<div class="relative z-20 flex-none" data-draft>
	<DraftBar
		title={name}
		chips={draft.barChips}
		step={draft.step === "setup" ? "setup" : "collect"}
		listOpen={draft.listOpen}
		{dropping}
		ontitle={(title) => (draft.title = title)}
		onstep={(step) => draft.setStep(step)}
		onlist={(open) => (draft.listOpen = open)}
		oncontinue={() => (draft.listOpen = true)}
		onremove={(key) => draft.removeChip(key)}
		ondiscard={() => draft.discardBar()}
	/>
	{#if draft.step === "collect" && draft.listOpen}
		<div class="absolute inset-x-4 top-[calc(100%+6px)] flex max-h-[calc(100dvh-180px)] flex-col max-sm:inset-x-2" data-draft-panel="collect">
			<DraftCollect rows={draft.rows} leftOut={draft.leftOut} loading={draft.planLoading} error={draft.planError} ontick={(key, on) => draft.tick(key, on)} onretry={() => void draft.readPlan()} onkeep={() => (draft.listOpen = false)} oncontinue={() => draft.setStep("setup")} />
		</div>
	{:else if draft.step === "setup"}
		<div class="absolute inset-x-4 top-[calc(100%+6px)] flex max-h-[calc(100dvh-180px)] flex-col max-sm:inset-x-2" data-draft-panel="setup">
			<DraftSetup
				about={draft.text}
				repos={draft.repoRows}
				rules={ruleRows}
				branch={draft.branchName}
				{directory}
				attached={draft.attachedCount}
				starts={STARTS}
				start={draft.startAs}
				startLine={LINES[draft.startAs]}
				openRule={draft.openRule}
				blocked={draft.blocked}
				busy={draft.busy}
				canEmpty={draft.startAs === "direct" || draft.startAs === "spec"}
				onabout={(text) => (draft.text = text)}
				onrepo={(id, on) => draft.tickRepo(id, on)}
				onbranch={(id, anchor) => draft.branchChoices.show(id, anchor)}
				onstart={(value) => (draft.startAs = value as typeof draft.startAs)}
				ontogglerule={(id) => (draft.openRule = draft.openRule === id ? null : id)}
				onback={() => { draft.setStep("collect"); draft.listOpen = true; }}
				onempty={() => void draft.createEmpty()}
				ongo={() => void draft.send()}
			>
				{#snippet extra()}
					{#if draft.startAs === "goal"}<GoalAutonomy value={draft.autonomy} onchange={(value) => (draft.autonomy = value)} />{/if}
				{/snippet}
				{#snippet rule(id)}
					{@const found = crew.rules.find((one) => one.id === id)}
					{#if found}
						{@const mine = draft.ruleOf(found)}
						<RuleCard name={mine.name} instructions={mine.instructions} agents={crew.agentsOf(mine).map((agent) => ({ id: agent.id, provider: agent.provider, label: agent.label }))} available={allAgents} mode={mine.mode} tag={draft.ruleChanges[id] ? "Changed for this project" : "Workspace"} changed={!!draft.ruleChanges[id]} onorder={(agentIds) => draft.changeRule(id, { agentIds })} onmode={(mode) => draft.changeRule(id, { mode })} />
					{/if}
				{/snippet}
			</DraftSetup>
		</div>
		{#if !draft.inline.length}<BranchChoicePopover choices={draft.branchChoices} {sources} />{/if}
	{/if}
</div>
