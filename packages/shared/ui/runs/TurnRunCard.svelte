<script lang="ts" module>
	import type { ToolCallKind, ToolCallStatus } from "./ToolCallRow.svelte";

	export interface TurnRunTool {
		id: string;
		kind: ToolCallKind;
		arg: string;
		status: ToolCallStatus;
		added?: number | null;
		removed?: number | null;
	}
	export interface TurnRunSubagent {
		id: string;
		label: string;
		status: "done" | "failed" | "running" | "pending";
		time?: string;
	}
	export type TurnRunStatus = "running" | "done" | "failed" | "waiting";
	/** A research doc the run read or cited (`yard research show` / `cite`). */
	export interface TurnRunResearch {
		id: string;
		title: string;
		/** Its page. */
		href?: string;
		/** "Topic", "v3". */
		label?: string;
	}
</script>

<script lang="ts">
	// An agent's turn as a run card in the conversation (Pane `.p-run`, W11): who ran it and how it went, its tool
	// calls (read / edit / bash / fetch with +x −y), how the tests went, the subagents it started and, under them, the
	// host's actions (Approve diff, Request changes). Stateless: the host maps the turn's activity to these props.
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import AgentMark from "../objects/AgentMark.svelte";
	import type { AgentMarkData } from "../objects/types.ts";
	import ToolCallRow from "./ToolCallRow.svelte";
	import TestSummary from "./TestSummary.svelte";
	import RunMenu, { type RunMenuActions } from "./RunMenu.svelte";

	interface Props {
		agent: AgentMarkData;
		title: string;
		status: TurnRunStatus;
		/** "5 tool calls · +4 −2 · 1 subagent". */
		sub?: string;
		tools?: TurnRunTool[];
		/** At most this many tool calls shown; the rest are counted, and `onmore` opens them. */
		max?: number;
		tests?: { passed: number; failed: number; skipped?: number; command?: string } | null;
		subagents?: TurnRunSubagent[];
		/** The research the run read or cited, as chips linking to each doc. */
		research?: TurnRunResearch[];
		error?: string | null;
		onmore?: () => void;
		/** The run's own page. */
		href?: string;
		actions?: Snippet;
		/** The ⋯ menu in the head (`RunMenu`): Retry failed step, Show changes, Open logs, Cancel run… */
		menu?: RunMenuActions | null;
		class?: string;
	}

	let { agent, title, status, sub, tools = [], max = 6, tests = null, subagents = [], research = [], error = null, onmore, href, actions, menu = null, class: klass = "" }: Props = $props();

	const STATUS: Record<TurnRunStatus, { icon: "loader-circle" | "circle-check" | "circle-x" | "circle-pause"; word: string }> = {
		running: { icon: "loader-circle", word: "Running" },
		done: { icon: "circle-check", word: "Done" },
		failed: { icon: "circle-x", word: "Failed" },
		waiting: { icon: "circle-pause", word: "Waiting" },
	};
	const shown = $derived(tools.length > max ? tools.slice(-max) : tools);
	const STEP_ICON = { done: "circle-check", failed: "circle-x", running: "loader-circle", pending: "circle-dashed" } as const;
</script>

<article class={["p-run", "y-turn-run", klass]} data-run-status={status} aria-label="{title}: {STATUS[status].word}">
	<header class="p-run-head">
		<AgentMark {...agent} size="sm" />
		<div class="min-w-0 flex-1">
			<div class="p-run-title truncate">
				{#if href}<a {href}>{title}</a>{:else}{title}{/if}
			</div>
			{#if sub}<div class="p-run-sub">{sub}</div>{/if}
		</div>
		<span class="y-state {status}">
			<Icon name={STATUS[status].icon} class={status === "running" ? "p-i sm spin" : "p-i sm"} />
			{STATUS[status].word}
		</span>
		{#if menu}<RunMenu {...menu} {status} {title} />{/if}
	</header>

	{#if tools.length}
		<div class="p-run-section y-tools">
			{#if tools.length > shown.length}
				{#if onmore}<button type="button" class="p-link p-c3" onclick={onmore}>{tools.length - shown.length} earlier tool calls</button>
				{:else}<span class="p-c3">{tools.length - shown.length} earlier tool calls</span>{/if}
			{/if}
			{#each shown as t (t.id)}
				<ToolCallRow kind={t.kind} arg={t.arg} status={t.status} added={t.added} removed={t.removed} />
			{/each}
		</div>
	{/if}

	{#if tests}
		<div class="p-run-section"><TestSummary {...tests} /></div>
	{/if}

	{#if subagents.length}
		<!-- Own section div: .p-steps' padding: 0 comes later in agents.css and wiped the section's padding. -->
		<div class="p-run-section"><ol class="p-steps" aria-label="Subagents">
			{#each subagents as s (s.id)}
				<li class={["p-step", s.status]}>
					<span class="p-step-ic"><Icon name={STEP_ICON[s.status]} class={s.status === "running" ? "p-i spin" : "p-i"} /></span>
					<!-- p-hstack: preflight makes the svg a block, which put the bot icon above the label. -->
					<div class="p-step-text p-hstack"><Icon name="bot" class="p-i xs" /> <span class="min-w-0 truncate">{s.label}</span></div>
					{#if s.time}<span class="p-step-time">{s.time}</span>{/if}
				</li>
			{/each}
		</ol></div>
	{/if}

	{#if research.length}
		<div class="p-run-section y-research" data-run-research>
			<span class="p-c3">Research used</span>
			<div class="p-chips">
				{#each research as r (r.id)}
					<svelte:element this={r.href ? "a" : "span"} class="p-chip" data-type="doc" href={r.href} title={r.label ? `${r.title} · ${r.label}` : r.title}>
						<Icon name="book-open" /><span class="p-chip-title">{r.title}</span>{#if r.label}<span class="p-chip-id">{r.label}</span>{/if}
					</svelte:element>
				{/each}
			</div>
		</div>
	{/if}

	{#if error}<div class="p-run-section y-error">{error}</div>{/if}

	{#if actions}<footer class="p-run-foot">{@render actions()}</footer>{/if}
</article>

<style>
	.y-tools {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.y-research {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.y-research .p-chip-id {
		margin-left: 4px;
	}
	.y-state {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: var(--text-sm);
		color: var(--text-2);
	}
	.y-state.failed {
		color: var(--danger-text);
	}
	.y-state.done {
		color: var(--success-text);
	}
	.y-error {
		color: var(--danger-text);
		font-size: var(--text-sm);
	}
</style>
