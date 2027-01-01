<script lang="ts">
	import PlanSteps from "./PlanSteps.svelte";

	import { onDestroy } from "svelte";
	import { CriteriaProgress, NextStepBar } from "@yard/shared/ui";
	import DemoFrame from "./DemoFrame.svelte";
	import { CRITERIA, SpecFlowDemo } from "./spec-flow.svelte.ts";

	const demo = new SpecFlowDemo();
	onDestroy(() => demo.destroy());
</script>

<DemoFrame title="From spec to pull request" said={demo.said} onreset={() => demo.reset()}>
	<div class="paper flex flex-col gap-[12px] rounded-(--r-3) bg-(--panel) p-[16px] text-fg">
		<div class="flex flex-wrap items-center gap-[10px]">
			<span class="min-w-0 flex-1 font-mono text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">spec.md · Bulk select in the asset library</span>
			<CriteriaProgress done={demo.criteriaDone} total={CRITERIA.length} />
		</div>
		<div class="flex flex-col gap-[6px] text-(length:--text-sm)/(--lh)">
			<span class="font-semibold">Goal</span>
			<span class="text-fg">People delete assets one at a time today. Let them pick many and act once.</span>
			<span class="mt-[6px] font-semibold">Acceptance criteria</span>
			{#each CRITERIA as criterion, i (criterion)}
				<span class="flex gap-[8px] text-fg"><span class="font-mono {i < demo.criteriaDone ? 'text-ok-text' : 'text-(--text-2)'}" aria-hidden="true">{i < demo.criteriaDone ? "☑" : "☐"}</span>{criterion}</span>
			{/each}
		</div>
		{#if demo.road !== "draft" && demo.road !== "closed"}
			<PlanSteps meta="CLAUDE OPUS · HIGH" steps={demo.steps} />
		{/if}
		{#if demo.road === "closed"}
			<p class="m-0 rounded-(--r-3) bg-bg-subtle px-[14px] py-[12px] text-(length:--text-sm)/(--lh) text-fg"><b class="text-fg">Closed</b> · archived with its chat and files. Reopen it any time from the sidebar.</p>
		{:else}
			<NextStepBar inline
				head={demo.state === "working" ? "Agent working" : demo.state === "done" ? demo.done.head : undefined}
				text={demo.state === "working" ? demo.stepText : demo.state === "done" ? demo.done.text : "Nothing is built until you start."}
				working={demo.state === "working"}
				tone={demo.state === "done" ? "ok" : "default"}
				actions={demo.state === "draft" ? [{ id: "discard", label: "Discard" }, { id: "start", label: "Start work", primary: true }] : demo.state === "working" ? [{ id: "stop", label: "Stop", danger: true }] : demo.done.actions}
				onaction={(id) => (id === "start" ? demo.start() : id === "stop" ? demo.stop() : id === "discard" ? demo.discard() : demo.act(id))}
			/>
		{/if}
	</div>
</DemoFrame>
