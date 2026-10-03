<script lang="ts">
	import { onDestroy } from "svelte";
	import { CriteriaProgress, PlanCard, SpecActionBar } from "@yard/shared/ui";
	import DemoFrame from "./DemoFrame.svelte";
	import { CRITERIA, SpecFlowDemo } from "./spec-flow.svelte.ts";

	const demo = new SpecFlowDemo();
	onDestroy(() => demo.destroy());
</script>

<DemoFrame title="From spec to pull request" said={demo.said} onreset={() => demo.reset()}>
	<div class="paper flex flex-col gap-[12px] rounded-[10px] bg-paper p-[16px] text-ink">
		<div class="flex flex-wrap items-center gap-[10px]">
			<span class="min-w-0 flex-1 font-mono text-[11px] font-medium tracking-[.05em] text-ink-3">spec.md · Bulk select in the asset library</span>
			<CriteriaProgress done={demo.criteriaDone} total={CRITERIA.length} />
		</div>
		<div class="flex flex-col gap-[6px] text-[13.5px] leading-[1.5]">
			<span class="font-semibold">Goal</span>
			<span class="text-ink-2">People delete assets one at a time today. Let them pick many and act once.</span>
			<span class="mt-[6px] font-semibold">Acceptance criteria</span>
			{#each CRITERIA as criterion, i (criterion)}
				<span class="flex gap-[8px] text-ink-2"><span class="font-mono {i < demo.criteriaDone ? 'text-paper-green' : 'text-ink-4'}" aria-hidden="true">{i < demo.criteriaDone ? "☑" : "☐"}</span>{criterion}</span>
			{/each}
		</div>
		{#if demo.road !== "draft" && demo.road !== "closed"}
			<PlanCard meta="CLAUDE OPUS · HIGH" steps={demo.steps} />
		{/if}
		{#if demo.road === "closed"}
			<p class="m-0 rounded-[12px] bg-paper-panel px-[14px] py-[12px] text-[12.5px] text-fg-2"><b class="text-white">Closed</b> · archived with its chat and files. Reopen it any time from the sidebar.</p>
		{:else}
			<SpecActionBar
				state={demo.state}
				worktreeCount={1}
				stepText={demo.stepText}
				doneHead={demo.done.head}
				doneText={demo.done.text}
				actions={demo.done.actions}
				onstart={() => demo.start()}
				onstop={() => demo.stop()}
				ondiscard={() => demo.discard()}
				onaction={(id) => demo.act(id)}
			/>
		{/if}
	</div>
</DemoFrame>
