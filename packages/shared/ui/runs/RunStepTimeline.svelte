<script lang="ts" module>
	export type RunStepKind = "read" | "edit" | "run" | "search" | "fetch" | "agent" | "step" | "command" | "move" | "other";
	export type RunStepStatus = "done" | "failed" | "running" | "pending" | "skipped";
	export interface RunTimelineStep {
		id: string;
		label: string;
		kind: RunStepKind;
		status: RunStepStatus;
		/** "21 s", "11:02". */
		time?: string | null;
		detail?: string | null;
		added?: number | null;
		removed?: number | null;
		log?: string[];
	}
</script>

<script lang="ts">
	// A run's steps in order (Pane `.p-steps`, W43): each step's state as an icon, its label, a tool call's row for
	// agent tool calls, and how long it took. A step with log lines opens to show them (`onopen` with its id).
	import { plural } from "../../src/format.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import ToolCallRow from "./ToolCallRow.svelte";

	interface Props {
		steps: RunTimelineStep[];
		/** The step whose log is open. */
		open?: string | null;
		onopen?: (id: string | null) => void;
		class?: string;
	}

	let { steps, open = null, onopen, class: klass = "" }: Props = $props();

	const STATE: Record<RunStepStatus, IconName> = { done: "circle-check", failed: "circle-x", running: "loader-circle", pending: "circle-dashed", skipped: "circle-slash" };
	const TOOL = new Set<RunStepKind>(["read", "edit", "run", "search", "fetch", "agent", "other"]);
	const toolKind = (k: RunStepKind) => (TOOL.has(k) ? (k as "read") : "other");
	const STEP_CLASS: Record<RunStepStatus, string> = { done: "done", failed: "failed", running: "running", pending: "pending", skipped: "pending" };
</script>

{#if steps.length}
	<ol class={["p-steps", klass]} aria-label="Steps">
		{#each steps as s (s.id)}
			<li class={["p-step", STEP_CLASS[s.status]]} data-step={s.kind}>
				<span class="p-step-ic"><Icon name={STATE[s.status]} class={s.status === "running" ? "p-i spin" : "p-i"} /></span>
				<div class="p-step-text min-w-0">
					{#if TOOL.has(s.kind)}
						<div>{s.label}</div>
						{#if s.detail}<ToolCallRow kind={toolKind(s.kind)} arg={s.detail} status={s.status === "failed" ? "failed" : s.status === "running" ? "running" : "done"} added={s.added} removed={s.removed} />{/if}
					{:else}
						<div>{s.label}</div>
						{#if s.detail}<div class="p-c3 y-detail">{s.detail}</div>{/if}
					{/if}
					{#if s.log?.length}
						<button type="button" class="p-link y-more" aria-expanded={open === s.id} onclick={() => onopen?.(open === s.id ? null : s.id)}>
							{open === s.id ? "Hide" : "Show"} {plural(s.log.length, "log line")}
						</button>
						{#if open === s.id}<pre class="p-codeblock y-log">{s.log.join("\n")}</pre>{/if}
					{/if}
				</div>
				{#if s.time}<span class="p-step-time">{s.time}</span>{/if}
			</li>
		{/each}
	</ol>
{:else}
	<p class="p-c3">No steps recorded.</p>
{/if}

<style>
	.y-detail {
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
	}
	.y-more {
		font-size: var(--text-sm);
	}
	.y-log {
		max-height: 240px;
		overflow: auto;
		margin-top: 4px;
	}
</style>
