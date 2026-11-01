<script lang="ts">
	import { GoalAlwaysAsk, GoalAutonomy, GoalSteps, PlanChangeCard, type GoalAlwaysAskItem, type GoalAutonomyValue } from "@yard/shared/ui";

	let { kind = "GoalAlwaysAsk", sample = "Default", autonomy = "ask", disabled = false }: { kind?: string; sample?: string; autonomy?: string; disabled?: boolean } = $props();

	const SAMPLES: Record<string, GoalAlwaysAskItem[]> = {
		Default: [
			{ kind: "apps", label: "App and domain changes" },
			{ kind: "secrets", label: "New secrets" },
			{ kind: "delete-data", label: "Deleting data" },
			{ kind: "spend", label: "Over €100 a month", amount: 100 },
		],
		Custom: [
			{ kind: "secrets", label: "New secrets" },
			{ kind: "spend", label: "Over €250 a month", amount: 250 },
			{ kind: "custom", label: "Emails to real users" },
		],
		Empty: [],
	};

	// The story keeps what the components hand back, as the work draft does.
	let items = $state<GoalAlwaysAskItem[]>([]);
	let value = $state<GoalAutonomyValue>("ask");
	$effect.pre(() => {
		items = SAMPLES[sample] ?? [];
	});
	$effect.pre(() => {
		value = autonomy === "autopilot" ? "autopilot" : "ask";
	});
</script>

{#if kind === "GoalAlwaysAsk"}
	<div class="w-full max-w-[720px] rounded-panel border border-line-strong bg-surface p-2.5">
		<GoalAlwaysAsk {items} onchange={(next) => (items = next)} {disabled} />
	</div>
{:else if kind === "GoalAutonomy"}
	<GoalAutonomy {value} onchange={(next) => (value = next)} {disabled} />
{:else if kind === "PlanChangeCard"}
	<div class="w-full max-w-[340px]">
		<PlanChangeCard
			lines={[
				{ op: "+", text: "Project: Threads beside a channel (3 criteria)" },
				{ op: "+", text: "Decision: a thread is a channel with a parent message" },
				{ op: "~", text: "Voice rooms start about half a day later" },
			]}
			undone={sample === "Undone"}
			onundo={() => (sample = "Undone")}
		/>
	</div>
{:else}
	<div class="w-full max-w-[760px]"><GoalSteps /></div>
{/if}
