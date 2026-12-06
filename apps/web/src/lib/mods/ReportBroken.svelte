<script lang="ts">
	/*
	 * Report broken (plan 04): Yard's first read of what went wrong with a mod, a run or a webhook, and its fixes. A key
	 * fix opens the setup step that asks for it; the rest of what the agent would need (steps, log, webhook history,
	 * files, never a secret's value) can be copied into an agent chat.
	 */
	import type { ModReportDto } from "@yard/shared/contract";
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal, Status, TextArea } from "@yard/shared/ui";
	import { api, unwrap } from "#lib/api.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	interface Props {
		workspaceId: string;
		modId: string;
		/** What was broken: a run, an entity the mod made, or a webhook. */
		target: { run?: string; entity?: string; webhook?: string };
		onclose: () => void;
		/** A fix that points at a setup step. */
		onstep?: (step: number) => void;
	}
	let { workspaceId, modId, target, onclose, onstep }: Props = $props();

	let note = $state("");
	let report = $state.raw<ModReportDto | null>(null);
	let busy = $state(false);

	async function send(): Promise<void> {
		busy = true;
		try {
			report = await unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/report", { params: { path: { ws: workspaceId, mod: modId } }, body: { ...target, ...(note.trim() ? { note: note.trim() } : {}) } }));
		} catch (err) {
			toasts.show((err as Error).message || "Report broken did not work.", "error");
		} finally {
			busy = false;
		}
	}

	const copy = () => report && void navigator.clipboard?.writeText(`${report.prompt}\n\n${report.context}`).then(() => toasts.show("Copied: paste it into an agent chat."));
	const fix = (step: number | null) => {
		if (step) onstep?.(step);
		onclose();
	};
</script>

<Modal label="Report broken" width={560} {onclose}>
	<DialogHeader title="Report broken" description="Yard reads the run, the webhook's calls and the mod's setup, and says what it sees." />
	<DialogBody>
		{#if !report}
			<TextArea label="What did you expect? (optional)" value={note} rows={3} oninput={(v) => (note = v)} />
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
		{#if report}<Button variant="secondary" size="sm" onclick={copy}>Copy for an agent</Button>{:else}<Button variant="primary" size="sm" loading={busy} onclick={() => void send()}>Look</Button>{/if}
	</DialogFooter>
</Modal>
