<!--
	One automation run (A66), as Pane's `.p-mrun`: where it was opened from, its headline (Done, 1 step skipped;
	Failed at Review) with how long and where it ran, the chips of its flow, its agent and its project, the bundle's
	path; Stop for a live run and Approve for one that waits; each step of the flow with its outcome, how long it took
	and its error, and the steps it has not reached; then "Change this automation" (the page's `change` composer) and
	Share in #channel and Run again. Stateless: the run page passes `RunDetailState`'s fields. One column: a phone's.
-->
<script lang="ts">
	import type { Snippet } from "svelte";
	import type { AutomationRun } from "@yard/shared/contract";
	import { timeAgo } from "@yard/shared";
	import { Alert, Button, Icon, KeyValue, Skeleton } from "@yard/shared/ui";
	import { runHeadline, type RunStepRow } from "./run-detail.svelte.ts";

	interface Props {
		run: AutomationRun | null;
		/** The automation's title, when it could be read. */
		title?: string | null;
		steps: readonly RunStepRow[];
		elapsed: string;
		loading?: boolean;
		error?: string | null;
		busy?: "stop" | "resume" | "again" | "pause" | "share" | null;
		live?: boolean;
		canResume?: boolean;
		runnerName?: string | null;
		now?: number;
		/** "From the Inbox": where the page was opened from (`?from=`). */
		from?: string | null;
		/** The flow chip: its name (`engine-news`) and the editor. */
		flow?: { name: string; href: string } | null;
		/** An agent chip, when a step of the flow is an agent's. */
		agent?: string | null;
		/** The project chip: its name, or "Org". */
		project?: string | null;
		/** The bundle's path, under the chips. */
		path?: string | null;
		/** "shed" for "Share in #shed"; none hides Share. */
		channel?: string | null;
		onstop: () => void;
		onresume: () => void;
		onrunagain?: (() => void) | null;
		onshare?: (() => void) | null;
		/** Change this automation: the composer that asks Claude to edit its flow. */
		change?: Snippet;
	}

	let p: Props = $props();

	type IconName = "circle-check" | "circle-x" | "loader-circle" | "circle-pause" | "circle-dashed" | "octagon-alert" | "timer" | "skip-forward" | "circle" | "triangle-alert";
	const LOOK: Record<RunStepRow["status"] | AutomationRun["status"], { icon: IconName; cls: string; label: string }> = {
		passed: { icon: "circle-check", cls: "done", label: "Passed" },
		failed: { icon: "circle-x", cls: "failed", label: "Failed" },
		error: { icon: "octagon-alert", cls: "failed", label: "Error" },
		timeout: { icon: "timer", cls: "failed", label: "Timed out" },
		skipped: { icon: "skip-forward", cls: "pending", label: "Skipped" },
		running: { icon: "loader-circle", cls: "running", label: "Running" },
		waiting: { icon: "circle-pause", cls: "running", label: "Waiting" },
		stopped: { icon: "circle-dashed", cls: "pending", label: "Stopped" },
		pending: { icon: "circle", cls: "pending", label: "Not reached" },
	};
	const HEAD_ICON = { ok: "circle-check", warn: "triangle-alert", fail: "circle-x", run: "loader-circle" } as const;

	const r = $derived(p.run);
	const head = $derived(r ? runHeadline(r, p.steps) : null);
	const rows = $derived(
		r
			? [
					{ key: "Trigger", value: r.trigger },
					{ key: "Started", value: timeAgo(r.startedAt, { now: p.now }) },
					{ key: "Run", value: r.id, mono: true },
				]
			: [],
	);
</script>

<div class="p-mrun run" data-run-detail>
	{#if p.loading && !r}
		<Skeleton width="100%" height="160px" />
	{:else if p.error && !r}
		<Alert tone="danger" title="The run could not be read">{p.error}</Alert>
	{:else if r && head}
		{#if p.from}<div class="p-mrun-from" data-run-from><Icon name="bell" size="sm" />{p.from}</div>{/if}
		<div class="p-mrun-status">
			<span class="p-mrun-icon {head.tone === 'run' ? '' : head.tone}"><Icon name={HEAD_ICON[head.tone]} /></span>
			<div class="grow">
				<div class="p-mrun-title" data-run-status={r.status}>{head.text}</div>
				<div class="p-c3">
					{p.elapsed || "—"}{r.test ? " · test run" : ""}
					{#if p.runnerName !== undefined}<span class="p-where {p.runnerName ? 'remote' : 'local'}"><Icon name={p.runnerName ? "server" : "laptop"} size="sm" />{p.runnerName ? `Remote · ${p.runnerName}` : "Project's computer"}</span>{/if}
				</div>
			</div>
		</div>
		{#if p.flow || p.agent || p.project}
			<div class="p-chips" data-run-chips>
				{#if p.flow}<a class="p-chip" data-type="flow" href={p.flow.href}><Icon name="workflow" /><span class="p-chip-title">{p.flow.name}</span><span class="p-ext">.flow</span></a>{/if}
				{#if p.agent}<span class="p-chip" data-type="agent"><Icon name="bot" /><span class="p-chip-title">{p.agent}</span></span>{/if}
				{#if p.project}<span class="p-proj"><span class="p-pdot {p.project === 'Org' ? 'all' : ''}" aria-hidden="true"></span>{p.project}</span>{/if}
			</div>
		{/if}
		{#if p.path}<div class="p-mono p-c3 path"><Icon name="folder" size="sm" /><span class="clip">{p.path}</span></div>{/if}

		{#if r.status === "waiting" && r.waitingFor}
			<Alert tone="warning" title="Waiting">{r.waitingFor}</Alert>
		{/if}
		{#if r.error}
			<Alert tone="danger" title="What went wrong">{r.error}</Alert>
		{/if}
		{#if p.live || p.canResume}
			<div class="p-hstack gap-2 acts">
				{#if p.canResume}<Button variant="primary" size="sm" icon="check" loading={p.busy === "resume"} disabled={!!p.busy} onclick={p.onresume} data-run-resume>Approve</Button>{/if}
				{#if p.live}<Button size="sm" icon="square" loading={p.busy === "stop"} disabled={!!p.busy} onclick={p.onstop} data-run-stop>Stop</Button>{/if}
			</div>
		{/if}

		<div class="p-mrun-sec">Steps</div>
		<div class="p-card">
			{#if !p.steps.length}
				<p class="p-c3 none">No step has run yet.</p>
			{:else}
				<ol class="p-steps p-mrun-steps" data-run-steps>
					{#each p.steps as s (s.id)}
						{@const look = LOOK[s.status]}
						<li class="p-step {s.degraded ? 'running' : look.cls}" data-run-step={s.status}>
							<span class="p-step-ic"><Icon name={s.degraded ? "triangle-alert" : look.icon} size="sm" /></span>
							<span class="p-step-text">
								<div>{s.name}</div>
								<div class="p-c3 p-sm">{s.degraded ? "Passed, degraded" : look.label} · {s.type}{s.note ? ` · ${s.note}` : ""}</div>
								{#if s.error}<div class="p-sm p-t-danger err">{s.error}</div>{/if}
							</span>
							{#if s.took}<span class="p-step-time">{s.took}</span>{/if}
						</li>
					{/each}
				</ol>
			{/if}
		</div>

		<details class="more">
			<summary class="p-c3 p-sm">Details</summary>
			<KeyValue {rows} />
		</details>

		{#if p.change}
			<div class="p-mrun-sec">Change this automation<span class="p-c3">Claude edits flow.yaml</span></div>
			<div data-run-change>{@render p.change()}</div>
		{/if}

		{#if p.onshare || p.onrunagain}
			<div class="p-mrun-actions">
				{#if p.onshare && p.channel}<Button icon="messages-square" loading={p.busy === "share"} disabled={!!p.busy} onclick={p.onshare} data-run-share>Share in #{p.channel}</Button>{:else}<span></span>{/if}
				{#if p.onrunagain}<Button icon="rotate-cw" loading={p.busy === "again"} disabled={!!p.busy || p.live} onclick={p.onrunagain} data-run-again>Run again</Button>{/if}
			</div>
		{/if}
	{/if}
</div>

<style>
	.run {
		max-width: 720px;
	}
	@media (min-width: 641px) {
		/* The page shell pads the column; on a phone .p-mrun keeps its own 16px. */
		.run {
			padding-left: 0;
			padding-right: 0;
		}
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
	.path {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: var(--text-sm);
		margin-top: -4px;
		white-space: nowrap;
		min-width: 0;
	}
	.clip {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.acts {
		flex-wrap: wrap;
	}
	.none {
		margin: 0;
		padding: 10px 12px;
	}
	.err {
		white-space: pre-wrap;
		word-break: break-word;
	}
	.more summary {
		cursor: pointer;
		margin-bottom: 6px;
	}
</style>
