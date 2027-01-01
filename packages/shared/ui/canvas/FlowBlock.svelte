<script lang="ts" module>
	import type { StatusTone } from "../Status.svelte";

	/** One step of the pipeline: its request and how it went in the last run. */
	export interface FlowBlockStep {
		method: string;
		target: string;
		status?: { label: string; tone: StatusTone } | null;
		/** "212 ms". */
		time?: string;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import Select, { type SelectOption } from "../controls/Select.svelte";
	import ChangedFilesNotice from "../monitors/ChangedFilesNotice.svelte";
	import DraftFooter from "../monitors/DraftFooter.svelte";
	import HistoryBars, { type HistoryBar } from "../monitors/HistoryBars.svelte";

	interface Props {
		name: string;
		/**
		 * A draft (not turned on): a dashed border, the word Draft, what it is and where it came from in a sentence, and a
		 * foot that says Ready or what it needs. No pipeline, no history and no environment switch.
		 */
		draft?: { summary: string; missing: number; busy?: boolean } | null;
		/** Linked files that changed since it was written: a notice in the information colour. */
		changed?: number;
		/** "Turn on" on a ready draft. */
		onturnon?: () => void;
		/** "Open" on a draft: the monitor with "Needs you" beside it. */
		ondraft?: () => void;
		/** "Review" on the changed-files notice: the flow's page. */
		onreview?: () => void;
		/** "Every 5 min", "On demand". */
		schedule?: string;
		status?: { label: string; tone: StatusTone } | null;
		steps?: FlowBlockStep[];
		/** What failed in the last run, in one sentence. */
		failure?: string | null;
		/** "Last run 2 min ago, 1.4 s". */
		lastRun?: string;
		history?: HistoryBar[];
		/** The environments to run in; the flow's own is `environmentId`. */
		environments?: SelectOption[];
		environmentId?: string | null;
		/** Still being read. */
		loading?: boolean;
		/** The flow is gone (deleted, or not this workspace's). */
		missing?: boolean;
		running?: boolean;
		/** The person may run it and change its environment. */
		canEdit?: boolean;
		onrun?: () => void;
		onenvironment?: (id: string | null) => void;
		/** Opens the flow editor. */
		onopen?: () => void;
	}

	let { name, draft = null, changed = 0, onturnon, ondraft, onreview, schedule, status, steps = [], failure, lastRun, history = [], environments = [], environmentId = null, loading = false, missing = false, running = false, canEdit = false, onrun, onenvironment, onopen }: Props = $props();

	const METHOD: Record<string, string> = { GET: "text-info-text", DELETE: "text-danger-text" };
	const NONE = "__none";
</script>

<div class={["flex h-full min-w-0 flex-col gap-3 overflow-hidden rounded-(--r-3) border bg-(--panel) p-3", draft && !missing ? "border-dashed border-line-strong" : "border-line"]} data-flow-block data-missing={missing ? "" : undefined} data-draft={draft && !missing ? "" : undefined}>
	<div class="flex min-w-0 items-center gap-2">
		<Tag>Flow</Tag>
		{#if draft && !missing}<span class="inline-flex h-6 flex-none items-center rounded-(--r-2) bg-(--hover) px-2 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)" data-draft-word>Draft</span>{/if}
		<!-- A draft reads like the other draft blocks: its kind and the word Draft, then its name on a line of its own. -->
		{#if !(draft && !missing)}<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh) font-semibold text-fg" title={name}>{name}</span>{/if}
		{#if missing}
			<Status label="Missing" tone="warn" />
		{:else if status && !draft}
			<Status label={status.label} tone={status.tone} />
		{/if}
	</div>
	{#if missing}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">This flow was deleted or is not in this workspace. Delete the block, or ask the agent to make the flow again.</p>
	{:else if loading}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Loading the flow…</p>
	{:else if draft}
		<span class="-mt-1 min-w-0 truncate text-(length:--text-md)/(--lh) font-semibold text-fg" title={name}>{name}</span>
		<p class="m-0 min-w-0 break-words text-(length:--text-sm)/(--lh) text-(--text-2)" data-draft-summary>{draft.summary}</p>
		<DraftFooter class="mt-auto" missing={draft.missing} {canEdit} busy={draft.busy} {onturnon} onopen={ondraft} />
	{:else}
		<div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
			{#if environments.length}
				<span class="flex items-center gap-2" data-nodrag>
					Runs in
					<Select size="sm" label="Environment" hideLabel value={environmentId ?? NONE} options={[{ value: NONE, label: "No environment" }, ...environments]} disabled={!canEdit} onchange={(v) => onenvironment?.(v === NONE ? null : v)} />
				</span>
			{/if}
			{#if schedule}<span>{schedule}</span>{/if}
			{#if lastRun}<span class="ml-auto">{lastRun}</span>{/if}
		</div>
		{#if steps.length}
			<ol class="m-0 flex list-none flex-col p-0" data-flow-pipeline>
				{#each steps as step, i (i)}
					<li class="flex flex-col">
						{#if i > 0}<span class="ml-4 h-2 w-px bg-line-strong" aria-hidden="true"></span>{/if}
						<div class={["flex min-w-0 items-center gap-2 rounded-(--r-2) border px-2.5 py-1.5", step.status?.tone === "danger" ? "border-danger" : "border-line"]} data-flow-step={i}>
							<span class="w-12 flex-none font-mono text-(length:--text-sm)/(--lh) font-semibold {METHOD[step.method] ?? 'text-fg'}">{step.method === "DELETE" ? "DEL" : step.method}</span>
							<span class="min-w-0 flex-1 truncate font-mono text-(length:--text-sm)/(--lh) text-fg" title={step.target}>{step.target}</span>
							{#if step.time}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{step.time}</span>{/if}
							{#if step.status}<Status label={step.status.label} tone={step.status.tone} variant="plain" />{/if}
						</div>
					</li>
				{/each}
			</ol>
		{:else}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">No steps yet. Open the editor to add the first request.</p>
		{/if}
		{#if failure}<p class="m-0 break-words rounded-(--r-2) bg-danger-bg px-2.5 py-1.5 text-(length:--text-sm)/(--lh) text-danger-text" data-flow-failure>{failure}</p>{/if}
		<ChangedFilesNotice count={changed} variant="block" {onreview} />
		<div class="mt-auto flex min-w-0 items-center gap-2" data-nodrag>
			{#if canEdit}<Button variant="secondary" size="sm" loading={running} disabled={running || steps.length === 0} onclick={() => onrun?.()}><Icon name="play" size={16} />{running ? "Running" : "Run now"}</Button>{/if}
			<Button variant="ghost" size="sm" onclick={() => onopen?.()}><Icon name="maximize-2" size={16} />Open</Button>
			{#if history.length}<HistoryBars bars={history} label="Last runs" height={18} class="ml-auto" />{/if}
		</div>
	{/if}
</div>
