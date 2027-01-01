<script lang="ts">
	/*
	 * Runs › Tests (W45): three tabs on one `TestsState`. Runs: the scope's test runs. Baselines: each repository's
	 * latest baseline (status, branch, commit, the failures it already had) with Retake. Configs: each repository's
	 * setup and commands. Stateless but for the tab, which the page keeps in `?tab=`.
	 */
	import { Alert, Button, EmptyState, RunsTable, Status, TabBar } from "@yard/shared/ui";
	import { runRow } from "./kpis.ts";
	import { baselineSummary, testCounts, type RepoTests, type TestsState, type TestsTab } from "./tests.svelte.ts";

	interface Props {
		tests: TestsState;
		tab: TestsTab;
		/** Project id → its key, for the runs table. */
		projects: ReadonlyMap<string, string>;
		phone?: boolean;
		now: Date;
		ontab: (tab: TestsTab) => void;
	}

	let { tests, tab, projects, phone = false, now, ontab }: Props = $props();

	const TABS = $derived([
		{ value: "runs", label: "Runs", count: tests.runsLoaded ? tests.runs.length : undefined },
		{ value: "baselines", label: "Baselines" },
		{ value: "configs", label: "Configs" },
	]);
	const rows = $derived(
		tests.runs.map((run) => ({ ...runRow(run, { projects, machines: new Map(), now }), detail: testCounts(run) })),
	);
	const repoName = (r: RepoTests) => `${r.project.key} · ${r.repo.fullName ?? r.repo.slug}`;
</script>

<div class="tests">
	<TabBar items={TABS} value={tab} label="Tests" onchange={(v) => ontab(v as TestsTab)} />

	{#if tests.error}
		<Alert tone="danger" title="Could not read the tests">{tests.error}</Alert>
	{/if}

	<div role="tabpanel" aria-label={TABS.find((t) => t.value === tab)?.label}>
		{#if tab === "runs"}
			{#if tests.failing}
				<p class="p-c3">{tests.failing} of {tests.runs.length} test runs failed in this period.</p>
			{/if}
			<RunsTable {rows} layout={phone ? "list" : "table"} label="Test runs" empty={tests.runsLoaded ? "No test runs in this period" : "Loading…"} />
		{:else if !tests.reposLoaded}
			<p class="p-c3">Loading…</p>
		{:else if !tests.repos.length}
			<EmptyState title="No repositories">Connect a repository to a project to run its tests.</EmptyState>
		{:else if tab === "baselines"}
			<table class="p-table">
				<thead><tr><th>Repository</th><th>Status</th><th>Branch</th><th>Commit</th><th>Known failures</th><th></th></tr></thead>
				<tbody>
					{#each tests.repos as r (r.project.id + r.repo.id)}
						{@const b = r.baseline?.baseline ?? null}
						{@const s = baselineSummary(r.baseline)}
						<tr>
							<td>{repoName(r)}</td>
							<td>
								{#if r.error}<Status label="Could not read" tone="danger" variant="plain" title={r.error} />
								{:else}<Status label={s.label} tone={s.tone} variant="plain" spin={b?.status === "running"} />{/if}
								{#if b?.stale}<span class="p-badge outline">Stale</span>{/if}
							</td>
							<td>{b?.branch ?? "—"}</td>
							<td class="p-num">{b ? b.sha.slice(0, 7) : "—"}</td>
							<td>
								{#if b?.failures.length}
									<ul class="fails">
										{#each b.failures.slice(0, 5) as f (f.file + f.name)}<li><code>{f.file}</code> {f.name}</li>{/each}
										{#if b.failures.length > 5}<li class="p-c3">and {b.failures.length - 5} more</li>{/if}
									</ul>
								{:else if b?.error}<span class="p-c3">{b.error}</span>
								{:else}<span class="p-c3">—</span>{/if}
							</td>
							<td>
								{#if r.config}
									<Button variant="ghost" size="sm" icon="refresh-cw" disabled={r.busy || b?.status === "running"} onclick={() => void tests.retake(r)}>Retake</Button>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{:else}
			<div class="configs">
				{#each tests.repos as r (r.project.id + r.repo.id)}
					<section class="p-card">
						<header class="p-card-head"><h3>{repoName(r)}</h3></header>
						<div class="p-card-body">
							{#if r.error}
								<p class="p-c3">{r.error}</p>
							{:else if !r.config}
								<p class="p-c3">No test config. Add one in the repository's settings.</p>
							{:else}
								{#if r.config.setup}<p><span class="p-c3">Setup</span> <code>{r.config.setup}</code></p>{/if}
								<table class="p-table">
									<thead><tr><th>Name</th><th>Command</th><th>Format</th><th>Timeout</th></tr></thead>
									<tbody>
										{#each r.config.commands as c (c.name)}
											<tr><td>{c.name}</td><td><code>{c.run}</code></td><td>{c.format}</td><td class="p-num">{c.timeoutMin} min</td></tr>
										{/each}
									</tbody>
								</table>
							{/if}
						</div>
					</section>
				{/each}
			</div>
		{/if}
	</div>
</div>

<style>
	.tests {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
	}
	.configs {
		display: grid;
		gap: var(--s3);
	}
	.fails {
		margin: 0;
		padding: 0;
		list-style: none;
	}
</style>
