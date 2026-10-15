<script lang="ts">
	import type { ReviewMeaning, ReviewProof } from "../../src/contract/review.ts";
	import Icon from "../Icon.svelte";
	import ReviewKind from "./ReviewKind.svelte";

	interface Props {
		meaning: ReviewMeaning;
		proof: ReviewProof | null;
		/** Rows a table shows before "and N more". */
		limit?: number;
	}

	let { meaning, proof, limit = 12 }: Props = $props();
</script>

<!-- A file read by meaning: what it says, not its lines. A snapshot as tables, a lockfile as packages, renames as pairs. -->
<div class="flex min-w-0 flex-col gap-3" data-review-meaning={meaning.type}>
	{#if meaning.type === "snapshot"}
		<div class="overflow-x-auto rounded-control border border-line">
			<table class="w-full border-collapse text-small">
				<thead><tr class="bg-bg-subtle text-left text-fg-muted"><th class="px-3 py-1.5 font-medium">Table</th><th class="px-3 py-1.5 font-medium">Status</th><th class="px-3 py-1.5 font-medium">Columns</th><th class="px-3 py-1.5 font-medium">Indexes, keys</th><th class="px-3 py-1.5 font-medium">In the SQL</th></tr></thead>
				<tbody>
					{#each meaning.tables.slice(0, limit) as table (table.name)}
						<tr class="border-t border-line align-top">
							<td class="px-3 py-1.5 font-mono text-fg">{table.name}</td>
							<td class="px-3 py-1.5"><ReviewKind label={table.status === "new" ? "New" : table.status === "removed" ? "Removed" : "Changed"} tone={table.status === "new" ? "info" : table.status === "removed" ? "danger" : "warn"} /></td>
							<td class="px-3 py-1.5">
								<details>
									<summary class="cursor-pointer text-fg">{table.columns.filter((c) => c.status !== "same").length} of {table.columns.length}</summary>
									<ul class="m-0 list-none p-0 pt-1 font-mono text-fg-muted">{#each table.columns as col (col.name)}<li>{col.name} <span class="text-fg-muted">{col.type}</span>{#if col.status !== "same"} · {col.status}{/if}</li>{/each}</ul>
								</details>
							</td>
							<td class="px-3 py-1.5 text-fg-muted">{table.indexes.length} {table.indexes.length === 1 ? "index" : "indexes"}, {table.foreignKeys.length} {table.foreignKeys.length === 1 ? "key" : "keys"}</td>
							<td class="px-3 py-1.5">{#if table.inSql}<span class="text-ok-text">Yes</span>{:else}<span class="text-danger-text">No</span>{/if}</td>
						</tr>
					{/each}
				</tbody>
			</table>
			{#if meaning.tables.length > limit}<p class="m-0 border-t border-line px-3 py-1.5 text-small text-fg-muted">and {meaning.tables.length - limit} more tables</p>{/if}
		</div>
		<p class="m-0 text-small text-fg-muted">Against {meaning.previous ?? "no previous snapshot"}{#if meaning.sql.length}; created in {meaning.sql.join(", ")}{/if}.</p>
	{:else if meaning.type === "lockfile"}
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
			{#each [["Added", meaning.added], ["Moved", meaning.moved], ["Removed", meaning.removed]] as const as [label, pkgs] (label)}
				<div class="flex min-w-0 flex-col gap-1">
					<span class="text-small font-medium text-fg">{label} <span class="font-normal text-fg-muted">{pkgs.length}</span></span>
					<ul class="m-0 list-none p-0 font-mono text-small text-fg-muted">
						{#each pkgs.slice(0, limit) as p (p.name)}<li class="truncate" title="{p.name} {p.from ?? ''} → {p.to ?? ''}">{p.name} {p.from && p.to ? `${p.from} → ${p.to}` : (p.to ?? p.from)}</li>{:else}<li>None</li>{/each}
						{#if pkgs.length > limit}<li>and {pkgs.length - limit} more</li>{/if}
					</ul>
				</div>
			{/each}
		</div>
		<p class="m-0 text-small text-fg-muted">{meaning.format}{#if meaning.manifests.length}; manifests changed: {meaning.manifests.join(", ")}{/if}.</p>
	{:else if meaning.type === "renames"}
		<div class="overflow-x-auto rounded-control border border-line">
			<table class="w-full border-collapse text-small">
				<thead><tr class="bg-bg-subtle text-left text-fg-muted"><th class="px-3 py-1.5 font-medium">Before</th><th class="px-3 py-1.5 font-medium">After</th><th class="px-3 py-1.5 font-medium">Paired by</th></tr></thead>
				<tbody>
					{#each meaning.rows.slice(0, limit * 3) as row (row.before)}
						<tr class="border-t border-line" data-rename-row={row.before}>
							<td class="px-3 py-1.5 font-mono text-fg-muted line-through">{row.before}</td>
							<td class="px-3 py-1.5 font-mono text-fg">{row.after}</td>
							<td class="px-3 py-1.5">{row.pairedBy}{#if row.guess} <ReviewKind label="A guess, check" tone="warn" />{/if}</td>
						</tr>
					{/each}
				</tbody>
			</table>
			{#if meaning.rows.length > limit * 3}<p class="m-0 border-t border-line px-3 py-1.5 text-small text-fg-muted">and {meaning.rows.length - limit * 3} more</p>{/if}
		</div>
		{#if meaning.breaking}<p class="m-0 flex items-start gap-2 text-small text-danger-text"><Icon name="warning" size={16} class="mt-0.5 flex-none" /><span><strong>Breaking:</strong> {meaning.breaking}</span></p>{/if}
	{:else if meaning.type === "journal"}
		<ul class="m-0 list-none p-0 text-small">{#each meaning.entries as e (e.tag)}<li class="font-mono">{e.tag} · <span class={e.inPullRequest ? "text-ok-text" : "text-danger-text"}>{e.inPullRequest ? "SQL in this pull request" : "no SQL in this pull request"}</span></li>{/each}</ul>
	{/if}
	{#if proof}
		<!-- Why it's folded: the rule, whether it holds, and what would open it again. -->
		<div class="flex flex-col gap-1 rounded-control border border-line bg-bg-subtle px-3 py-2" data-review-proof={proof.holds ? "holds" : "fails"}>
			<span class="flex flex-wrap items-center gap-2 text-small font-medium text-fg">
				{#if meaning.type === "generated"}Detected: {meaning.detected}.{:else}Why it's folded{/if}
				<ReviewKind label={proof.holds ? "Proof holds" : "Proof fails, not folded"} tone={proof.holds ? "ok" : "danger"} />
			</span>
			<span class="text-small text-fg-muted"><strong class="font-medium text-fg">{proof.rule}.</strong> {proof.detail}</span>
		</div>
	{/if}
</div>
