<script lang="ts">
	/*
	 * Report broken (plan 04): Yard's first read of what went wrong with a mod, a run or a webhook, and its fixes. A key
	 * fix opens the setup step that asks for it; the rest of what the agent would need (steps, log, webhook history,
	 * files, never a secret's value) can be copied into an agent chat. Logic: `report-broken.svelte.ts`.
	 */
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal, Status, TextArea } from "@yard/shared/ui";
	import type { ReportBrokenState } from "./report-broken.svelte.ts";

	interface Props {
		/** The note and Yard's read of it, made by the page each time the dialog opens for what was broken. */
		model: ReportBrokenState;
		onclose: () => void;
		/** A fix that points at a setup step. */
		onstep?: (step: number) => void;
	}
	let { model, onclose, onstep }: Props = $props();
	const report = $derived(model.report);

	const fix = (step: number | null) => {
		if (step) onstep?.(step);
		onclose();
	};
</script>

<Modal label="Report broken" width={560} {onclose}>
	<DialogHeader title="Report broken" description="Yard reads the run, the webhook's calls and the mod's setup, and says what it sees." />
	<DialogBody>
		{#if !report}
			<TextArea label="What did you expect? (optional)" value={model.note} rows={3} oninput={(v) => (model.note = v)} />
		{:else}
			<div class="flex flex-col gap-3" data-report={report.diagnosis.cause}>
				<Status variant="banner" tone={report.diagnosis.cause === "unknown" ? "info" : "warn"} label={report.diagnosis.title}>{report.diagnosis.detail}</Status>
				{#if report.diagnosis.fixes.length}
					<div class="flex flex-wrap gap-2">
						{#each report.diagnosis.fixes as f (f.label)}<Button size="sm" variant={f.setupStep ? "primary" : "secondary"} onclick={() => fix(f.setupStep)}>{f.label}</Button>{/each}
					</div>
				{/if}
			</div>
		{/if}
	</DialogBody>
	<DialogFooter>
		<Button variant="ghost" size="sm" onclick={onclose}>Close</Button>
		{#if report}<Button variant="secondary" size="sm" onclick={() => model.copy()}>Copy for an agent</Button>{:else}<Button variant="primary" size="sm" loading={model.busy} onclick={() => void model.send()}>Look</Button>{/if}
	</DialogFooter>
</Modal>
