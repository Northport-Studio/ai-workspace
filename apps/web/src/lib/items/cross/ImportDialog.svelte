<script lang="ts">
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal, TextArea, TextField, Toggle } from "@yard/shared/ui";
	import type { ImportPreview } from "./import.svelte.ts";

	/**
	 * Import items from a CSV or TSV sheet (W23), the plan mod's sprint-sheet import in Items: paste, see which columns
	 * are read and the first titles, optionally make a cycle for them. Stateless: `ImportState`'s fields in.
	 */
	let {
		text,
		preview,
		withCycle,
		cycleName,
		startsOn,
		endsOn,
		cycleProblem = null,
		ready,
		busy = false,
		error = null,
		skipped = [],
		ontext,
		oncycle,
		onsubmit,
		onclose,
	}: {
		text: string;
		preview: ImportPreview;
		withCycle: boolean;
		cycleName: string;
		startsOn: string;
		endsOn: string;
		cycleProblem?: string | null;
		ready: boolean;
		busy?: boolean;
		error?: string | null;
		/** Rows the last import left out, and why. */
		skipped?: { line: number; reason: string }[];
		ontext: (text: string) => void;
		oncycle: (patch: { withCycle?: boolean; cycleName?: string; startsOn?: string; endsOn?: string }) => void;
		onsubmit: () => void;
		onclose: () => void;
	} = $props();

	const read = $derived(
		Object.entries(preview.columns)
			.filter(([, header]) => header)
			.map(([name]) => name),
	);
</script>

<Modal label="Import items" width={620} {onclose}>
	<DialogHeader title="Import items" description="Paste a CSV or TSV sheet with a header row: title, then kind, priority, due and assignee if you have them." />
	<DialogBody>
		<TextArea value={text} label="Sheet" placeholder={"title\tpriority\tdue\nFix the login page\thigh\t2027-01-08"} rows={8} oninput={ontext} />
		{#if text.trim()}
			<div class="preview" aria-live="polite">
				{#if preview.problem}
					<p class="p-c3 problem">{preview.problem}</p>
				{:else}
					<p class="p-c2">{preview.rows} {preview.rows === 1 ? "row" : "rows"}, {preview.separator === "tab" ? "tab" : "comma"} separated. Reads {read.join(", ")}{preview.ignored.length ? `; leaves out ${preview.ignored.join(", ")}` : ""}.</p>
					<ul class="p-list" role="list">
						{#each preview.sample as title, i (i)}<li class="p-row p-row-tight"><span class="p-row-title">{title || "(no title: skipped)"}</span></li>{/each}
					</ul>
				{/if}
			</div>
		{/if}
		<label class="toggle-row">
			<Toggle checked={withCycle} label="Put them in a new cycle" onchange={(on) => oncycle({ withCycle: on })} />
			<span>Put them in a new cycle</span>
		</label>
		{#if withCycle}
			<div class="cycle">
				<TextField value={cycleName} label="Cycle" placeholder="Sprint 12" size="sm" oninput={(value) => oncycle({ cycleName: value })} />
				<TextField value={startsOn} label="Starts" placeholder="YYYY-MM-DD" size="sm" mono oninput={(value) => oncycle({ startsOn: value })} />
				<TextField value={endsOn} label="Ends" placeholder="YYYY-MM-DD" size="sm" mono error={cycleProblem} oninput={(value) => oncycle({ endsOn: value })} />
			</div>
		{/if}
		{#if error}<p class="problem" role="alert">{error}</p>{/if}
		{#if skipped.length}
			<ul class="p-list" role="list" aria-label="Skipped rows">
				{#each skipped as skip (skip.line)}<li class="p-row p-row-tight"><span class="p-row-meta">Line {skip.line}</span><span class="p-row-title">{skip.reason}</span></li>{/each}
			</ul>
		{/if}
	</DialogBody>
	<DialogFooter>
		<Button variant="ghost" onclick={onclose}>Cancel</Button>
		<Button variant="primary" icon="upload" disabled={!ready} loading={busy} onclick={onsubmit}>Import {preview.problem ? "" : `${preview.rows} `}items</Button>
	</DialogFooter>
</Modal>

<style>
	.preview {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.toggle-row {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.problem {
		color: var(--danger-text);
	}
	.cycle {
		display: grid;
		grid-template-columns: 2fr 1fr 1fr;
		gap: 8px;
	}
</style>
