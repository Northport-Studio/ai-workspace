<script lang="ts" module>
	import type { DraftField, EvidenceItem, IncidentDraftContent } from "../../src/contract/status.ts";

	export interface DraftReviewData {
		id: string;
		kind: "brief" | "postmortem" | "update";
		status: "pending" | "ready" | "error" | "reviewed" | "applied" | "discarded";
		draft: IncidentDraftContent | null;
		/** Claims dropped because they cited no valid evidence. */
		dropped: number;
		error: string | null;
		agent: string | null;
		model: string | null;
		createdAt: string;
	}

	/** The fields of a draft that have something to apply, in the order a postmortem reads. */
	export function draftFields(content: IncidentDraftContent | null): DraftField[] {
		if (!content) return [];
		const order: DraftField[] = ["summary", "impact", "rootCause", "contributingFactors", "resolution", "lessons", "actionItems"];
		return order.filter((key) => {
			const v = content[key];
			return Array.isArray(v) ? v.length > 0 : typeof v === "string" && v.trim().length > 0;
		});
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Checkbox from "../Checkbox.svelte";
	import Status, { type StatusTone } from "../Status.svelte";
	import { POSTMORTEM_SECTIONS } from "./PostmortemEditor.svelte";

	interface Props {
		draft: DraftReviewData;
		/** What it was written from; empty while it loads. */
		evidence: EvidenceItem[];
		/** The fields chosen to apply. */
		selected: DraftField[];
		canEdit?: boolean;
		/** An action under way. */
		busy?: "review" | "apply" | null;
		onselect?: (fields: DraftField[]) => void;
		onreview?: () => void;
		onapply?: () => void;
	}

	let { draft, evidence, selected, canEdit = false, busy = null, onselect, onreview, onapply }: Props = $props();

	const STATUS: Record<DraftReviewData["status"], { label: string; tone: StatusTone }> = {
		pending: { label: "Writing", tone: "info" },
		ready: { label: "Needs review", tone: "warn" },
		reviewed: { label: "Reviewed", tone: "info" },
		applied: { label: "Applied", tone: "ok" },
		error: { label: "Failed", tone: "danger" },
		discarded: { label: "Discarded", tone: "neutral" },
	};
	const SOURCE: Record<string, string> = {
		incident: "Incident",
		incident_update: "Update",
		flow_run: "Flow run",
		step_result: "Step",
		cron_ping: "Cron ping",
		cron_execution: "Cron execution",
		alert: "Alert",
		recovery: "Recovery",
	};
	const LABEL: Record<DraftField, string> = { ...Object.fromEntries(POSTMORTEM_SECTIONS.map((s) => [s.key, s.label])), actionItems: "Action items" } as Record<DraftField, string>;

	const word = $derived(STATUS[draft.status]);
	const fields = $derived(draftFields(draft.draft));
	const applicable = $derived(canEdit && (draft.status === "ready" || draft.status === "reviewed"));
	const anchor = (evidenceId: string) => `evidence-${draft.id}-${evidenceId}`;
	const number = (evidenceId: string) => evidenceId.replace(/^ev/, "");
	const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });

	function show(evidenceId: string) {
		const el = document.getElementById(anchor(evidenceId));
		if (!el) return;
		el.scrollIntoView({ block: "nearest", behavior: "auto" });
		el.focus({ preventScroll: true });
	}

	function toggle(field: DraftField, on: boolean) {
		onselect?.(on ? [...selected.filter((f) => f !== field), field] : selected.filter((f) => f !== field));
	}

	/** The plain values of an evidence item's detail, for one line under it. */
	function details(detail: unknown): string[] {
		if (!detail || typeof detail !== "object") return [];
		return Object.entries(detail as Record<string, unknown>)
			.filter(([, v]) => v !== null && v !== undefined && v !== "" && typeof v !== "object")
			.slice(0, 6)
			.map(([k, v]) => `${k}: ${String(v)}`);
	}
</script>

{#snippet claims(title: string, note: string, list: { text: string; citations: string[] }[], kind: string)}
	<section class="flex flex-col gap-2" data-draft-claims={kind}>
		<div class="flex flex-wrap items-baseline gap-x-2">
			<h4 class="m-0 text-(length:--text-md)/(--lh) font-semibold">{title}</h4>
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{note}</span>
		</div>
		{#if list.length}
			<ul class="m-0 flex list-disc flex-col gap-1.5 pl-5">
				{#each list as claim, i (i)}
					<li class="break-words text-(length:--text-md)/(--lh) text-fg">
						{claim.text}
						{#each claim.citations as id (id)}
							<button type="button" class="ml-1 inline-flex h-6 min-w-6 items-center justify-center rounded-(--r-2) border border-line bg-(--panel) px-1.5 align-baseline text-(length:--text-sm)/(--lh) text-accent-text hover:bg-(--hover)" aria-label="Evidence {number(id)}" data-cite={id} onclick={() => show(id)}>{number(id)}</button>
						{/each}
					</li>
				{/each}
			</ul>
		{:else}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">None.</p>
		{/if}
	</section>
{/snippet}

<article class="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]" data-draft-review={draft.id} data-draft-status={draft.status}>
	<div class="flex min-w-0 flex-col gap-4">
		<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
			<h3 class="m-0 text-h3 font-semibold">{draft.kind === "brief" ? "Brief" : draft.kind === "update" ? "Update draft" : "Postmortem draft"}</h3>
			<Status label={word.label} tone={word.tone} />
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{[...new Set([draft.agent, draft.model])].filter(Boolean).concat(when(draft.createdAt)).join(", ")}</span>
		</div>
		{#if draft.status === "pending"}
			<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">Your agent is writing it from the evidence on the right. This takes up to two minutes.</p>
		{:else if draft.status === "error"}
			<p class="m-0 break-words text-(length:--text-md)/(--lh) text-danger-text" role="alert">{draft.error ?? "The draft could not be written."}</p>
		{:else if draft.draft}
			{#if draft.dropped}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{draft.dropped} {draft.dropped === 1 ? "claim was" : "claims were"} left out because {draft.dropped === 1 ? "it cited" : "they cited"} no evidence.</p>{/if}
			{@render claims("Observations", "What the evidence shows.", draft.draft.observations, "observations")}
			{@render claims("Hypotheses", "Not confirmed: check them before you use them.", draft.draft.hypotheses, "hypotheses")}
			{#if fields.length}
				<section class="flex flex-col gap-2" data-draft-fields>
					<h4 class="m-0 text-(length:--text-md)/(--lh) font-semibold">For the postmortem</h4>
					<ul class="m-0 flex list-none flex-col gap-2 p-0">
						{#each fields as field (field)}
							{@const value = draft.draft[field]}
							<li class="flex min-w-0 gap-2 rounded-(--r-2) border border-line p-3" data-draft-field={field}>
								{#if applicable}<Checkbox checked={selected.includes(field)} label="Apply {LABEL[field]}" onchange={(on) => toggle(field, on)} />{/if}
								<div class="flex min-w-0 flex-1 flex-col gap-1">
									<span class="text-(length:--text-sm)/(--lh) font-medium text-fg">{LABEL[field]}</span>
									{#if Array.isArray(value)}
										<ul class="m-0 flex list-disc flex-col gap-0.5 pl-5 text-(length:--text-md)/(--lh) text-fg">
											{#each value as item, i (i)}<li class="break-words">{item.title}{item.owner ? `, ${item.owner}` : ""}{item.dueDate ? `, due ${item.dueDate}` : ""}</li>{/each}
										</ul>
									{:else}
										<p class="m-0 whitespace-pre-line break-words text-(length:--text-md)/(--lh) text-fg">{value}</p>
									{/if}
								</div>
							</li>
						{/each}
					</ul>
				</section>
			{/if}
			{#if canEdit && (draft.status === "ready" || draft.status === "reviewed")}
				<div class="flex flex-wrap items-center gap-2">
					{#if draft.status === "ready"}<Button variant="secondary" size="sm" loading={busy === "review"} onclick={() => onreview?.()}>Mark reviewed</Button>{/if}
					{#if fields.length}<Button variant="secondary" size="sm" loading={busy === "apply"} disabled={!selected.length} onclick={() => onapply?.()}>{selected.length ? `Apply ${selected.length} ${selected.length === 1 ? "field" : "fields"} to the postmortem` : "Choose fields to apply"}</Button>{/if}
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Applying does not publish anything.</span>
				</div>
			{/if}
		{/if}
	</div>
	<aside class="flex min-w-0 flex-col gap-2" aria-label="Evidence" data-draft-evidence>
		<h4 class="m-0 text-(length:--text-md)/(--lh) font-semibold">Evidence</h4>
		{#if evidence.length}
			<ol class="m-0 flex max-h-[520px] list-none flex-col gap-1.5 overflow-y-auto p-0">
				{#each evidence as item (item.id)}
					{@const line = details(item.detail)}
					<li id={anchor(item.id)} tabindex="-1" class="flex min-w-0 flex-col gap-0.5 rounded-(--r-2) border border-line px-3 py-2 focus:border-line-strong focus:bg-(--press)" data-evidence={item.id}>
						<span class="flex min-w-0 items-baseline gap-2">
							<span class="flex-none text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{number(item.id)}</span>
							<span class="min-w-0 flex-1 break-words text-(length:--text-sm)/(--lh) font-medium text-fg">{item.title}</span>
						</span>
						<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{SOURCE[item.sourceType] ?? item.sourceType}, {when(item.occurredAt)}</span>
						{#if line.length}<span class="break-words font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{line.join(", ")}</span>{/if}
					</li>
				{/each}
			</ol>
		{:else}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{draft.status === "pending" ? "Collected; shown once loaded." : "None."}</p>
		{/if}
	</aside>
</article>
