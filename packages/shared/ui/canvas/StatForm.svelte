<script lang="ts" module>
	/** What "Show as" offers; the empty value lets the result decide. */
	export type StatShowAs = "" | "stat" | "line" | "table";
	export const STAT_SHOW_AS: { value: StatShowAs; label: string }[] = [
		{ value: "", label: "Let the result decide" },
		{ value: "stat", label: "Number" },
		{ value: "line", label: "Graph" },
		{ value: "table", label: "Table" },
	];
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Segmented from "../controls/Segmented.svelte";
	import Select from "../controls/Select.svelte";
	import TextArea from "../TextArea.svelte";

	interface Props {
		/** "Add a stat", or "Change the question" for one that exists; null when the dialog around it has the title. */
		heading?: string | null;
		/** The workspace's databases. */
		sources: { id: string; name: string }[];
		/** The databases are still being read. */
		loading?: boolean;
		sourceId: string;
		question: string;
		showAs: StatShowAs;
		/** The database is fixed (a stat that exists keeps its own): it is named, not chosen. */
		fixedSource?: boolean;
		busy?: boolean;
		error?: string | null;
		/** The label of the one button: "Ask". */
		submitLabel?: string;
		onsource?: (id: string) => void;
		onquestion: (value: string) => void;
		onshowas: (value: StatShowAs) => void;
		/** "Connect a database": the page opens its dialog. Absent: not offered. */
		onconnect?: () => void;
		onsubmit: () => void;
	}

	let { heading = "Add a stat", sources, loading = false, sourceId, question, showAs, fixedSource = false, busy = false, error = null, submitLabel = "Ask", onsource, onquestion, onshowas, onconnect, onsubmit }: Props = $props();

	const CONNECT = "__connect";
	const ready = $derived(question.trim().length >= 3 && sources.some((source) => source.id === sourceId));
	const current = $derived(sources.find((source) => source.id === sourceId));

	function keydown(event: KeyboardEvent) {
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && ready && !busy) {
			event.preventDefault();
			onsubmit();
		}
	}
</script>

<!-- The small form a stat starts from: which database, the question in plain words, and how to draw the answer. -->
<form
	class="flex min-w-0 flex-col gap-4"
	data-stat-form
	onsubmit={(event) => {
		event.preventDefault();
		if (ready && !busy) onsubmit();
	}}
>
	{#if heading}<h2 class="m-0 text-(length:--text-md)/(--lh) font-semibold text-fg">{heading}</h2>{/if}

	{#if loading}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" role="status">Reading the databases.</p>
	{:else if sources.length === 0}
		<div class="flex flex-col gap-2" data-stat-form-empty>
			<span class="text-(length:--text-sm)/(--lh) font-medium text-fg">Database</span>
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">No database is connected yet. A stat asks a PostgreSQL database of yours, read-only; its address and password are sealed.</p>
			{#if onconnect}<div><Button variant="secondary" size="sm" onclick={() => onconnect()}>Connect a database</Button></div>{/if}
		</div>
	{:else if fixedSource}
		<div class="flex flex-col gap-1.5">
			<span class="text-(length:--text-sm)/(--lh) font-medium text-fg">Database</span>
			<span class="font-mono text-(length:--text-sm)/(--lh) text-fg" data-stat-form-source>{current?.name ?? "A database that is gone"}, read-only</span>
		</div>
	{:else}
		<div data-stat-form-source>
			<Select
				label="Database"
				value={sourceId}
				options={[...sources.map((source) => ({ value: source.id, label: source.name, hint: "Read-only" })), ...(onconnect ? [{ value: CONNECT, label: "Connect a database" }] : [])]}
				full
				onchange={(value) => (value === CONNECT ? onconnect?.() : onsource?.(value))}
			/>
		</div>
	{/if}

	<div data-stat-form-question>
		<TextArea label="Question" value={question} rows={2} placeholder="How many teams signed up this week?" oninput={onquestion} onkeydown={keydown} />
	</div>

	<div class="flex min-w-0 flex-col gap-1.5">
		<span class="text-(length:--text-sm)/(--lh) font-medium text-fg">Show as</span>
		<div class="min-w-0 overflow-x-auto" data-stat-form-show><Segmented items={STAT_SHOW_AS} value={showAs} label="Show as" onchange={(value) => onshowas(value as StatShowAs)} /></div>
	</div>

	{#if error}<p class="m-0 break-words text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{error}</p>{/if}

	<div class="flex min-w-0 items-center gap-3">
		<span class="min-w-0 flex-1 text-(length:--text-sm)/(--lh) text-(--text-2)">You approve the query before it runs.</span>
		<Button variant="primary" type="submit" loading={busy} disabled={!ready}>{submitLabel}</Button>
	</div>
</form>
