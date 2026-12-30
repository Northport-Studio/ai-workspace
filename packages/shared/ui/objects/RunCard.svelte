<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import AgentMark from "./AgentMark.svelte";
	import { agentMarkFor } from "./agent-mark.ts";
	import type { AgentMarkData, RunStatus, StepStatus } from "./types.ts";

	export interface RunStep {
		label: string;
		status: StepStatus;
		time?: string;
	}

	/** An agent's run (Pane's `.p-run`): who runs it, its status and its steps. */
	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "title" | "class"> {
		/** The agent's provider id from the catalog, or a mark of its own. */
		agent: string | AgentMarkData;
		title: string;
		status: RunStatus;
		sub?: string;
		steps?: RunStep[];
		/** The run's menu; without it there is no options button. */
		onoptions?: (e: MouseEvent) => void;
		footer?: Snippet;
		class?: string;
	}

	let { agent, title, status, sub, steps = [], onoptions, footer, class: klass = "", ...rest }: Props = $props();

	const STATUS: Record<RunStatus, string> = { running: "Running", done: "Done", failed: "Failed", waiting: "Waiting for you" };
	const STEP_ICON: Record<StepStatus, IconName> = { done: "circle-check", failed: "circle-x", running: "loader-circle", pending: "circle-dashed" };
	const mark = $derived(typeof agent === "string" ? agentMarkFor(agent) : agent);
</script>

<div {...rest} class={["p-run", `is-${status}`, klass]}>
	<div class="p-run-head">
		<AgentMark {...mark} />
		<div class="min-w-0">
			<div class="p-run-title">{title}</div>
			<div class="p-run-sub">{STATUS[status]}{sub ? ` · ${sub}` : ""}</div>
		</div>
		{#if onoptions}
			<button type="button" class="p-ib sm" aria-label="Run options" onclick={onoptions}><Icon name="ellipsis" class="p-i" /></button>
		{/if}
	</div>
	{#if steps.length}
		<div class="p-run-section">
			<ol class="p-steps">
				{#each steps as s, i (i)}
					<li class="p-step {s.status}">
						<span class="p-step-ic"><Icon name={STEP_ICON[s.status]} class={["p-i sm", s.status === "running" && "spin"].filter(Boolean).join(" ")} /></span>
						<div class="p-step-text"><div>{s.label}</div></div>
						{#if s.time}<span class="p-step-time">{s.time}</span>{/if}
					</li>
				{/each}
			</ol>
		</div>
	{/if}
	{#if footer}<div class="p-run-foot">{@render footer()}</div>{/if}
</div>
