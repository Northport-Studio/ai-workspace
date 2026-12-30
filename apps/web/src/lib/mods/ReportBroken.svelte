<script lang="ts">
	/*
	 * Report broken (plan 04), inline beside the runs as the prototype's `mod-broken`: What's wrong (Yard's read of the
	 * run, the webhook's calls and the mod's setup), then the suggested fixes, numbered, each with the button that does
	 * it (a key opens its setup step). What the agent would need (steps, log, webhook history, files, never a secret's
	 * value) can be copied into an agent chat. Logic: `report-broken.svelte.ts`.
	 */
	import type { ModFix } from "@yard/shared/contract";
	import { Button, Status, TextArea } from "@yard/shared/ui";
	import Pane from "./page/Pane.svelte";
	import { fixAction } from "./page/mod-page.ts";
	import type { ReportBrokenState } from "./report-broken.svelte.ts";

	interface Props {
		/** The note and Yard's read of it, made by the page for what was picked (a run, a webhook, the whole mod). */
		model: ReportBrokenState;
		/** What was read: `run 11:04`, `the mod`. */
		what: string;
		/** A fix's button was pressed. */
		onfix: (fix: ModFix) => void;
	}
	let { model, what, onfix }: Props = $props();
	const report = $derived(model.report);
	const fixes = $derived((report?.diagnosis.fixes ?? []).map((f) => ({ fix: f, ...fixAction(f) })));
</script>

<div class="flex min-w-0 flex-col gap-4" data-report={report?.diagnosis.cause ?? (model.busy ? "reading" : "none")}>
	<Pane title="What's wrong" note={model.busy ? "reading…" : `read ${what}`}>
		{#if report}
			<div class="flex gap-3">
				<Status variant="icon" tone={report.diagnosis.cause === "unknown" ? "info" : "danger"} label={report.diagnosis.cause === "unknown" ? "Unclear" : "Problem"} />
				<div class="flex min-w-0 flex-col gap-1">
					<span class="font-semibold">{report.diagnosis.title}</span>
					<p class="m-0 text-(length:--text-sm)/(--lh)">{report.diagnosis.detail}</p>
				</div>
			</div>
		{:else if model.busy}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Yard is reading the run log, the mod's steps and its setup…</p>
		{:else}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Yard reads the run, the webhook's calls and the mod's setup, and says what it sees.</p>
		{/if}
		<TextArea label="What did you expect? (optional)" value={model.note} rows={2} oninput={(v) => (model.note = v)} />
		<Button size="sm" variant={report ? "secondary" : "primary"} class="w-fit" loading={model.busy} onclick={() => void model.send()}>{report ? "Look again" : "Look"}</Button>
	</Pane>
	{#if report}
		<Pane title="Suggested fixes">
			{#if !fixes.length}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Nothing to fix by hand: copy it for an agent to look deeper.</p>{/if}
			<ol class="m-0 flex list-none flex-col p-0">
				{#each fixes as f, i (f.fix.label)}
					<li class="flex items-start gap-3 border-t border-line py-2 first:border-t-0" data-fix={f.fix.kind}>
						<span class="flex size-6 flex-none items-center justify-center rounded-full bg-bg-subtle text-(length:--text-sm)/(--lh) text-(--text-2)">{i + 1}</span>
						<span class="min-w-0 flex-1 text-(length:--text-sm)/(--lh) font-semibold">{f.fix.label}</span>
						{#if f.go}<Button size="sm" variant={i === 0 ? "primary" : "secondary"} onclick={() => onfix(f.fix)}>{f.label}</Button>{/if}
					</li>
				{/each}
			</ol>
			<Button size="sm" variant="ghost" class="w-fit" onclick={() => model.copy()}>Copy for an agent</Button>
		</Pane>
	{/if}
	<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Yard reads run logs and the mod's steps. It never sees a key; they show as [hidden].</p>
</div>
