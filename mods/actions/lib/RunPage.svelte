<script lang="ts">
	/*
	 * A run: the header (Actions › action › Run N, its status in words, what started it and when, Cancel while it runs),
	 * the steps as a timeline at the left (status, duration, summary, files made, sign-in and wait lines) and, at the
	 * right, the selected step's log with Run again from here, what the run waits for (Approve, or the person outside
	 * Yard it waits for) and what the agent found when it failed. On a narrow page the log goes under the timeline.
	 */
	import { ActionDiagnosis, ActionRunStep, Banner, Button, Icon, Spinner, Status } from "@yard/shared/ui";
	import { bytes, duration, runStatus, stepStatus } from "./format.ts";
	import type { RunPageState } from "./run-page.svelte.ts";

	interface Props {
		page: RunPageState;
		base: string;
		canEdit: boolean;
		/** When it started, in words: "13:58", "yesterday". */
		started: string;
		onfix: () => void;
		onedit: () => void;
	}

	let { page, base, canEdit, started, onfix, onedit }: Props = $props();

	const run = $derived(page.run!);
	const actionHref = $derived(`${base}/actions/${encodeURIComponent(run.actionSlug)}`);
	const status = $derived(runStatus(run));
	const selected = $derived(page.selected);
	const index = $derived(selected ? run.steps.findIndex((s) => s.stepId === selected.stepId) : -1);
	const lines = $derived((page.log?.text ?? "").replace(/\n$/, "").split("\n"));
	const lineClass = (line: string) => (/^(error|fatal)\b|error!|failed/i.test(line) ? "text-danger-text" : /waiting|::yard-wait|confirm/i.test(line) ? "text-warn-text" : /^\$ /.test(line) ? "text-fg-muted" : "text-fg");
	const waitingStep = $derived(run.steps.find((s) => s.status === "waiting") ?? null);
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="action-run" data-run-status={run.status}>
	<div class="flex min-w-0 flex-wrap items-center gap-2 border-b border-line px-6 py-3 max-sm:px-4">
		<nav class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-body" aria-label="Breadcrumb">
			<a href={`${base}/actions`} class="flex flex-none items-center gap-1.5 text-fg-muted no-underline hover:text-fg"><Icon name="zap" size={16} />Actions</a>
			<Icon name="chevron-right" size={14} class="flex-none text-fg-muted" />
			<a href={actionHref} class="min-w-0 truncate text-fg-muted no-underline hover:text-fg">{run.actionTitle}</a>
			<Icon name="chevron-right" size={14} class="flex-none text-fg-muted" />
			<span class="flex-none font-medium" data-run-heading>Run {run.number}{run.preview ? " (test)" : ""}</span>
		</nav>
		<span data-run-status-chip={status.label}><Status label={status.label} tone={status.tone} icon={status.icon} /></span>
		<span class="text-small text-fg-muted">{[run.label, `started ${started}`, run.versionNumber ? `v${run.versionNumber}` : null].filter(Boolean).join(" · ")}</span>
		{#if page.active && canEdit}<Button variant="secondary" size="sm" loading={page.busy === "cancel"} onclick={() => void page.cancel()}><span data-run-cancel>Cancel</span></Button>{/if}
	</div>

	<div class="@container min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="flex min-w-0 gap-6 px-6 pb-16 pt-5 max-sm:px-4 @max-[860px]:flex-col">
			<ol class="m-0 flex min-w-0 flex-1 list-none flex-col gap-3 p-0" aria-label="Steps" data-run-steps>
				{#each run.steps as step, i (step.stepId)}
					<li>
						<ActionRunStep
							number={i + 1}
							title={step.name}
							state={step.status}
							status={stepStatus(step.status, step.durationMs)}
							summary={step.status === "waiting" && step.waitingLabel ? `Waiting for ${step.waitingLabel}` : step.approvedBy ? `Approved by ${step.approvedBy}` : step.summary}
							outputs={step.outputs.map((o) => ({ path: o.path, size: bytes(o.bytes) }))}
							events={step.events}
							last={i === run.steps.length - 1}
							selected={selected?.stepId === step.stepId}
							onselect={() => page.pick(step.stepId)}
						/>
					</li>
				{/each}
				{#if run.error && run.status === "failed"}<li><Banner tone="red">{run.error}</Banner></li>{/if}
			</ol>

			<aside class="flex min-w-0 flex-col gap-4 @min-[861px]:w-[440px] @min-[861px]:flex-none" aria-label="Step log" data-run-side>
				{#if waitingStep && run.waitingFor === "approval"}
					<Banner tone="amber">
						<span data-run-waiting="approval">{waitingStep.name}: waiting for approval{waitingStep.waitingLabel ? ` from ${waitingStep.waitingLabel}` : ""}.</span>
						{#snippet action()}
							{#if run.canApprove}<Button variant="primary" size="sm" loading={page.busy === "approve"} onclick={() => void page.approve()}><span data-run-approve>Approve</span></Button>{/if}
						{/snippet}
					</Banner>
				{:else if waitingStep}
					<Banner tone="amber">
						<span data-run-waiting="person">Waiting for {waitingStep.waitingLabel ?? run.waitingLabel ?? "a person"}. The step goes on once it is confirmed; it fails if nobody does in time.</span>
						{#snippet action()}
							{#if run.canApprove}<Button variant="secondary" size="sm" loading={page.busy === "approve"} onclick={() => void page.approve()}>Confirmed</Button>{/if}
						{/snippet}
					</Banner>
				{/if}

				{#if selected}
					<div class="flex min-w-0 flex-wrap items-start gap-3">
						<div class="flex min-w-0 flex-1 flex-col">
							<span class="text-small text-fg-muted">Step {index + 1} · log{selected.exitCode !== null ? ` · exit ${selected.exitCode}` : ""}{selected.durationMs ? ` · ${duration(selected.durationMs)}` : ""}</span>
							<h2 class="m-0 truncate text-body font-semibold">{selected.name}</h2>
						</div>
						{#if canEdit && !page.active}<Button variant="secondary" size="sm" loading={page.busy === "again"} onclick={() => void page.again(selected.stepId)}><Icon name="play" size={14} /><span data-run-again>Run again from here</span></Button>{/if}
					</div>
					<div class="min-w-0 overflow-hidden rounded-panel border border-line bg-bg-subtle" data-run-log={selected.stepId}>
						{#if page.logError}
							<p class="m-0 px-3 py-2 text-small text-danger-text">{page.logError}</p>
						{:else if page.logLoading && !page.log?.text}
							<div class="flex items-center gap-2 px-3 py-2 text-small text-fg-muted"><Spinner size={10} />Reading the log…</div>
						{:else if !page.log?.text}
							<p class="m-0 px-3 py-2 text-small text-fg-muted">{selected.status === "not_run" || selected.status === "pending" ? "This step has not run." : "Nothing in the log."}</p>
						{:else}
							{#if page.log.truncated}<p class="m-0 border-b border-line px-3 py-1.5 text-small text-fg-muted">The last 256 KB of the log.</p>{/if}
							<pre class="m-0 max-h-[420px] overflow-auto whitespace-pre-wrap px-3 py-2 font-mono text-small leading-relaxed [overflow-wrap:anywhere]">{#each lines as line, i (i)}<span class={lineClass(line)}>{line}</span>{"\n"}{/each}</pre>
						{/if}
					</div>
				{/if}

				{#if run.repos?.length}
					<div class="flex min-w-0 flex-col gap-1 text-small text-fg-muted" data-run-repos>
						{#each run.repos as r (`${r.slug}@${r.ref}`)}
							<div class="flex min-w-0 flex-wrap items-center gap-1.5" data-run-repo={r.slug}>
								<Icon name="git-branch" size={14} />
								<span class="font-mono text-fg">{r.slug} @ {r.ref}</span>
								{#if r.sha}<span class="font-mono">{r.sha.slice(0, 7)}</span>{/if}
								{#if r.error}<span class="text-warn-text">fetch failed; used the last copy</span>{/if}
							</div>
						{/each}
					</div>
				{/if}

				{#if run.diagnosis}
					<ActionDiagnosis agent={run.diagnosis.agent} text={run.diagnosis.text} proposed={run.diagnosis.versionId ? "It proposed a fix: see Versions." : null} {canEdit} {onfix} {onedit} />
				{:else if run.status === "failed" && canEdit}
					<div class="flex min-w-0 flex-wrap items-center gap-2">
						<Button variant="secondary" size="sm" loading={page.busy === "diagnose"} disabled={page.diagnosing} onclick={() => void page.diagnose()}><Icon name="message-square" size={14} /><span data-run-diagnose>{page.diagnosing ? "The agent is looking at it…" : "Ask the agent what went wrong"}</span></Button>
						<Button variant="ghost" size="sm" onclick={onedit}><Icon name="pencil" size={14} />Edit myself</Button>
					</div>
				{/if}
			</aside>
		</div>
	</div>
</div>
