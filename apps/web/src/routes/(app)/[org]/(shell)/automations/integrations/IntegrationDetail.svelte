<!--
	The selected integration under the table (round 3): its title, version and folder with Versions, Run tests and
	Ask to fix; the prompt it was made from; what it uses (its login and secrets), where it lives and who made it; its
	tests as Pane's test bar with the last log; and its versions when asked for. Stateless: the page passes the row,
	its detail and its versions.
-->
<script lang="ts">
	import type { BuiltIntegration, BuiltIntegrationDetail, BuiltIntegrationVersion } from "@yard/shared/contract";
	import { timeAgo } from "@yard/shared";
	import { Badge, Button, KeyValue, TestSummary } from "@yard/shared/ui";
	import { capabilityOf, madeByText, testCounts, testsLabel } from "./built.ts";

	interface Props {
		integration: BuiltIntegration;
		detail: BuiltIntegrationDetail | null;
		versions: BuiltIntegrationVersion[] | null;
		versionsOpen: boolean;
		projectName: string;
		loginName: (id: string) => string | null;
		memberName: (id: string) => string | null;
		busy: boolean;
		now?: number;
		onTest: () => void;
		onAsk: () => void;
		onVersions: () => void;
	}
	const p: Props = $props();
	const i = $derived(p.integration);
	const counts = $derived(testCounts(i));
	const rows = $derived([
		{ key: "Uses", value: capabilityOf(i, p.loginName) },
		{ key: "Lives in", value: `${p.projectName} · ${i.path}/`, mono: false },
		{ key: "Made by", value: madeByText(i, p.memberName) },
		{ key: "Tested", value: i.tests.testedAt ? timeAgo(i.tests.testedAt, { now: p.now }) : testsLabel(i).text },
	]);
	const failing = $derived(i.tests.state === "failing" || i.buildState === "failed");
</script>

<section class="p-card" aria-label={i.title} data-integration-detail={i.id}>
	<div class="p-card-head">
		<span class="p-h4 p-ell">{i.title}</span>
		{#if i.version}<Badge tone="outline">v{i.version}</Badge>{/if}
		<span class="p-c3 p-mono p-sm p-ell path">{i.path}/</span>
		<div class="p-card-actions">
			<Button size="sm" variant="ghost" icon="history" pressed={p.versionsOpen} onclick={p.onVersions} data-integration-versions>Versions</Button>
			<Button size="sm" icon="flask-conical" disabled={p.busy || i.buildState === "building" || i.version === 0} onclick={p.onTest}>Run tests</Button>
			<Button size="sm" icon="bot" disabled={p.busy || i.buildState === "building"} onclick={p.onAsk}>{failing ? "Ask to fix" : "Ask to change"}</Button>
		</div>
	</div>
	<div class="p-card-body body">
		<p class="p-c2 prompt">“{i.prompt}”</p>
		{#if i.buildState === "failed" && i.buildError}<div class="p-alert danger" role="alert"><div class="p-alert-title">The last build failed</div><div>{i.buildError}</div></div>{/if}
		<KeyValue {rows} keyWidth={96} />
		{#if i.tests.total}
			<TestSummary passed={counts.passed} failed={counts.failed} skipped={counts.skipped} command="bun test" />
		{:else}
			<p class="p-c3 p-sm">{i.buildState === "building" || i.tests.state === "writing" ? "The agent is writing its tests." : "No tests have run yet."}</p>
		{/if}
		{#if p.detail?.testsLog}
			<details class="log">
				<summary class="p-sm p-c2">Last test log</summary>
				<pre class="p-mono p-sm">{p.detail.testsLog}</pre>
			</details>
		{/if}
		{#if p.versionsOpen}
			<div data-integration-version-list>
				<h3 class="p-field-label">Versions</h3>
				{#if !p.versions}
					<p class="p-c3 p-sm">Reading the versions…</p>
				{:else if !p.versions.length}
					<p class="p-c3 p-sm">No version is saved yet.</p>
				{:else}
					<div class="p-list lined">
						{#each p.versions as v (v.id)}
							<div class="p-row">
								<span class="p-mono">v{v.number}</span>
								<span class="p-row-title p-ell" title={v.prompt}>{v.prompt}</span>
								<span class="p-row-meta">{v.testsTotal != null ? `${v.testsPassed ?? 0} of ${v.testsTotal} · ` : ""}{timeAgo(v.createdAt, { now: p.now })}</span>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		{/if}
	</div>
</section>

<style>
	.path {
		min-width: 0;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.prompt {
		margin: 0;
	}
	.log pre {
		margin: 6px 0 0;
		max-height: 240px;
		overflow: auto;
		white-space: pre-wrap;
		background: var(--panel);
		padding: 8px;
		border-radius: var(--r-2);
	}
	h3 {
		margin: 0 0 4px;
	}
	/* A phone: the head's buttons wrap under the title. */
	@media (max-width: 639px) {
		.p-card-head {
			flex-wrap: wrap;
			height: auto;
			padding-block: 8px;
		}
		.path {
			flex-basis: 100%;
			order: 3;
		}
	}
</style>
