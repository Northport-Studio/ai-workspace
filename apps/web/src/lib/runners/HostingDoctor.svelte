<script lang="ts">
	import { Button } from "@yard/shared/ui";
	import { behindDocs } from "#lib/format/runner-hosting.ts";
	import type { HostingBusy, HostingDoctorReport } from "#lib/state/runner-hosting.svelte.ts";

	interface Props {
		report: HostingDoctorReport | null;
		busy?: HostingBusy;
		applied?: string[];
		ondoctor: () => void;
		onapply?: () => void;
	}

	let { report, busy = null, applied = [], ondoctor, onapply }: Props = $props();

	const mark = { ok: "✓", warn: "!", fail: "✗", skipped: "-" } as const;
	const tone = { ok: "text-ok-text", warn: "text-warn-text", fail: "text-danger-text", skipped: "text-(--text-2)" } as const;
	const skippedChecks = $derived(report?.checks.filter((c) => c.status === "skipped") ?? []);
</script>

<div class="flex flex-col gap-[10px] rounded-(--r-3) border border-line bg-(--panel) px-4 py-3" data-hosting-doctor>
	<div class="flex flex-wrap items-center gap-3.5">
		<div class="flex min-w-[200px] flex-1 flex-col gap-0.5">
			<span class="text-(length:--text-md)/(--lh) font-medium">Hosting doctor</span>
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Finds out why hosting behind a proxy fails and proposes a fix. It only reads: nothing changes until you click Apply. <a class="underline" href={behindDocs("doctor")}>How it works</a></span>
		</div>
		<Button variant="secondary" size="sm" loading={busy === "doctor"} disabled={busy !== null} onclick={ondoctor}>{report ? "Run again" : "Run the check"}</Button>
	</div>
	{#if report}
		<span class="text-(length:--text-md)/(--lh) font-medium" data-doctor-mode={report.mode}>{report.modeSummary}</span>
		<ul class="flex flex-col gap-[4px]" data-doctor-checks>
			{#each report.checks as c (c.id)}
				<li class="flex gap-2 text-(length:--text-sm)/(--lh)" data-doctor-check={c.status}>
					<span class="w-4 shrink-0 font-mono {tone[c.status]}">{mark[c.status]}</span>
					<span><span class="font-medium">{c.title}</span> <span class="text-(--text-2)">{c.reason}</span></span>
				</li>
			{/each}
		</ul>
		{#if report.skipped.length && !skippedChecks.length}
			<ul class="flex flex-col gap-[2px] text-(length:--text-sm)/(--lh) text-(--text-2)" data-doctor-skipped>
				{#each report.skipped as s (s.check)}<li>Could not check {s.check}: {s.why}</li>{/each}
			</ul>
		{/if}
		{#if applied.length}
			<span class="text-(length:--text-sm)/(--lh) text-ok-text" data-doctor-applied>Applied: {applied.join("; ")}</span>
		{/if}
		{#if report.proposal}
			<div class="flex flex-col gap-[8px]" data-doctor-proposal>
				<span class="text-(length:--text-sm)/(--lh)">{report.proposal.summary}</span>
				{#if report.proposal.unifiedDiff}<pre class="max-h-[320px] overflow-auto rounded-(--r-3) border border-line bg-bg px-3 py-2 font-mono text-(length:--text-sm)/(--lh)" data-doctor-diff>{report.proposal.unifiedDiff}</pre>{/if}
				{#if report.proposal.manual.length}
					<ul class="list-disc pl-5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-doctor-manual>
						{#each report.proposal.manual as step (step)}<li>{step}</li>{/each}
					</ul>
				{/if}
				{#if report.proposal.applicable && onapply}
					<div><Button size="sm" loading={busy === "apply"} disabled={busy !== null} onclick={onapply}>Apply</Button></div>
				{/if}
			</div>
		{/if}
		{#if report.route}
			<span class="text-(length:--text-sm)/(--lh) {report.route.ok ? 'text-ok-text' : 'text-danger-text'}" data-doctor-route={report.route.cause}>Route test: {report.route.message}{report.route.fix ? ` ${report.route.fix}` : ""}</span>
		{/if}
	{/if}
</div>
