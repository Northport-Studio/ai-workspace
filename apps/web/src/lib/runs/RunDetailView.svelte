<script lang="ts">
	/*
	 * A run's page body (W43): its state and facts, the diagnosis with its fixes when it failed, how its tests went, its
	 * moves between machines, then Steps (the timeline), Log (virtualised), Artifacts and Comments. On a phone it is one
	 * column and the facts card goes under the head. The page makes `RunPage` and owns the address.
	 */
	import type { RunDiagnosis } from "@yard/shared/contract";
	import { Button, DiagnosisAlert, EmptyState, Icon, RunLog, RunMoveLine, RunStatusLabel, RunStepTimeline, Tabs, TestSummary } from "@yard/shared/ui";
	import type { Snippet } from "svelte";
	import { KIND_LABEL } from "./kpis.ts";
	import { formatBytes } from "@yard/shared";
	import type { RunPage, RunTab } from "./run.svelte.ts";
	import InsertIntoDoc from "#lib/library/InsertIntoDoc.svelte";
	import type { DocInsert } from "#lib/prototypes/doc-insert.svelte.ts";

	interface Props {
		page: RunPage;
		/** "SHED Run #1203". */
		label: string;
		phone?: boolean;
		/** The chat the turn ran in; the project's page. */
		chatHref?: string | null;
		projectHref?: string | null;
		backHref: string;
		onfix?: (fix: RunDiagnosis["fixes"][number]) => void;
		/** Puts a question about the run in Ask; the person sends it. */
		onask?: () => void;
		comments?: Snippet;
		/** "Insert into a doc": the run as a card in one of its project's docs; null for a run with no project. */
		insert?: DocInsert | null;
	}

	let { page, label, phone = false, chatHref = null, projectHref = null, backHref, onfix, onask, comments, insert = null }: Props = $props();

	const d = $derived(page.detail);
	const r = $derived(d?.run ?? null);
	const tests = $derived(r && (r.testsPassed != null || r.testsFailed != null) ? { passed: r.testsPassed ?? 0, failed: r.testsFailed ?? 0 } : null);
	const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
	const ICON = { file: "file-text", screenshot: "image", recording: "video" } as const;
</script>

<div class="y-run" class:phone data-run={r?.number}>
	{#if page.missing}
		<EmptyState title="No such run">It was deleted, or it is in a project you cannot open. <a class="p-link" href={backHref}>Back to Runs</a></EmptyState>
	{:else if page.error && !d}
		<EmptyState title="Could not read the run">{page.error}</EmptyState>
	{:else if !d || !r}
		<p class="p-c3">Loading…</p>
	{:else}
		<header class="y-head">
			<div class="y-title">
				<RunStatusLabel status={r.status} variant="chip" title={r.diagnosis?.text} />
				<h2 class="truncate">{r.title}</h2>
			</div>
			<div class="p-c3 y-facts">
				<span>{label}</span>
				<span>{KIND_LABEL[r.kind]}</span>
				{#each page.facts as f, i (i)}<span>{f}</span>{/each}
			</div>
			<div class="y-actions">
				{#if chatHref}<Button variant="secondary" size="sm" icon="message-circle" href={chatHref}>Open chat</Button>{/if}
				{#if projectHref}<Button variant="ghost" size="sm" icon="folder" href={projectHref}>Project</Button>{/if}
				{#if onask}<Button variant="ghost" size="sm" icon="bot" onclick={onask}>Ask about this</Button>{/if}
				{#if insert}<InsertIntoDoc {insert} />{/if}
			</div>
		</header>

		{#if r.status === "failed" && r.diagnosis}
			<DiagnosisAlert
				run={label}
				cause={r.diagnosis.cause}
				text={r.diagnosis.text}
				fixes={onfix ? r.diagnosis.fixes : []}
				ranOn={d.machineName}
				busy={page.fixes.busyOf(r.id)}
				onfix={(f) => onfix?.(f)}
				onexplain={onask}
			/>
		{/if}

		{#if tests || d.failures.length}
			<section class="p-card y-pad" aria-label="Tests">
				<TestSummary passed={tests?.passed ?? 0} failed={tests?.failed ?? d.failures.length} command={d.command ?? undefined} failures={d.failures} max={phone ? 3 : 8} />
			</section>
		{/if}

		{#if d.moves.length}
			<section class="p-card y-pad y-moves" aria-label="Moves">
				{#each d.moves as m (m.id)}<RunMoveLine from={m.fromName} to={m.toName} state={m.state} reason={m.reason} at={time(m.at)} />{/each}
			</section>
		{/if}

		<section class="p-card" aria-label="Run">
			<Tabs items={page.tabs.map((t) => ({ value: t.id, label: t.label, count: t.count ?? undefined }))} value={page.tab} onchange={(v) => page.show(v as RunTab)} label="Run" variant="underline" />
			<div class="y-pad">
				{#if page.tab === "steps"}
					<RunStepTimeline steps={page.steps} open={page.openStep} onopen={(id) => page.toggleStep(id)} />
				{:else if page.tab === "log"}
					<RunLog lines={d.log.lines} total={d.log.total} height={phone ? "50vh" : "480px"} label="{label} log" />
				{:else if page.tab === "artifacts"}
					{#if d.artifacts.length}
						<ul class="y-files">
							{#each d.artifacts as a (a.path)}
								{@const open = page.artifactHref(a.path)}
								{@const save = page.artifactHref(a.path, true)}
								<li data-artifact={a.path}>
									<Icon name={ICON[a.kind]} class="p-i sm" />
									{#if open}<a class="p-link p-mono truncate" href={open} target="_blank" rel="noopener">{a.path}</a>{:else}<span class="p-mono truncate">{a.path}</span>{/if}
									<span class="p-c3 p-num">{formatBytes(a.size)}</span>
									{#if save}<Button variant="ghost" size="sm" icon="download" href={save} label="Download {a.path}" data-download={a.path}>Download</Button>{/if}
								</li>
							{/each}
						</ul>
					{:else}
						<p class="p-c3">This run kept no files.</p>
					{/if}
				{:else if page.tab === "comments" && comments}
					{@render comments()}
				{/if}
			</div>
		</section>
	{/if}
</div>

<style>
	.y-run {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 14px 20px 24px;
		max-width: 1100px;
		min-width: 0;
	}
	.y-run.phone {
		padding: 10px 12px 20px;
	}
	.y-head {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}
	.y-title {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
	}
	.y-title h2 {
		margin: 0;
		font-size: var(--text-lg);
		font-weight: 600;
	}
	.y-facts {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 12px;
		font-size: var(--text-sm);
	}
	.y-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.y-pad {
		padding: 12px 14px;
	}
	.y-moves {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.y-files {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.y-files li {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		font-size: var(--text-sm);
	}
	.y-files li :global(.p-num) {
		margin-left: auto;
	}
</style>
