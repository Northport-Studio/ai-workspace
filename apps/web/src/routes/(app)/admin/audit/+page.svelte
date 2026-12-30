<script lang="ts">
	/* Audit log: the `audit_event` table, filtered by area, by who acted and by a search; a row's detail shows what was sent. */
	import { onMount } from "svelte";
	import { EmptyState, KeyValue, Select, Skeleton, Table, type TableColumn, TextField } from "@yard/shared/ui";
	import { admin } from "#lib/admin/admin.svelte.ts";
	import AdminDetail from "#lib/admin/AdminDetail.svelte";
	import { auditActors, auditArea, auditAreas, filterAudit, showingText } from "#lib/admin/tables.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => void admin.loadAudit());
	const COLUMNS: TableColumn[] = [
		{ key: "action", label: "Change" },
		{ key: "actor", label: "By", width: "180px" },
		{ key: "ip", label: "From", width: "140px" },
		{ key: "at", label: "When", align: "end", width: "120px" },
	];
	/** The actor filter's value for someone who left (their id is gone); "" is anyone. */
	const LEFT = "~left";

	let query = $state(""); // ui-state: the search
	let area = $state(""); // ui-state: the area filter, "" for any
	let actor = $state(""); // ui-state: the actor filter, "" for anyone
	let selectedId = $state<string | null>(null); // ui-state: the row the detail shows

	const events = $derived(admin.audit ?? []);
	const areas = $derived([{ value: "", label: "Any area" }, ...auditAreas(events).map((a) => ({ value: a, label: a }))]);
	const actors = $derived([{ value: "", label: "Anyone" }, ...auditActors(events).map((a) => ({ value: a.id || LEFT, label: a.name }))]);
	const rows = $derived(filterAudit(events, { query, area, actor: actor === LEFT ? null : actor }));
	const selected = $derived(rows.find((e) => e.id === selectedId) ?? null);
	const target = (e: (typeof events)[number]) => (e.targetKind ? `${e.targetKind}${e.targetId ? ` ${e.targetId}` : ""}` : "");
</script>

<p class="p-c2 admin-lede">Every change made from this panel, by whom and from where. Secrets in what was sent are removed before it is stored.</p>
{#if !admin.audit}
	<Skeleton width={240} />
{:else if events.length === 0}
	<EmptyState size="page" icon="scroll-text" title="Nothing yet">Changes made here are listed as they happen.</EmptyState>
{:else}
	<div class="admin-filters">
		<div class="admin-search"><TextField size="sm" label="Search" placeholder="Search by change, target, person or address" value={query} oninput={(v) => (query = v)} /></div>
		<Select size="sm" label="Area" value={area} options={areas} onchange={(v) => (area = v)} />
		<Select size="sm" label="By" value={actor} options={actors} onchange={(v) => (actor = v)} />
	</div>
	{#if rows.length === 0}
		<EmptyState size="page" icon="search" title="No change matches">Try another area, person or search.</EmptyState>
	{:else}
		<div class={["admin-split", { open: !!selected }]}>
			<div class="p-card admin-table" data-admin-audit>
				<Table columns={COLUMNS} {rows} label="Audit log" selected={selected ? [selected.id] : []} onselect={(id) => (selectedId = selectedId === id ? null : id)}>
					{#snippet cell(e, c)}
						{#if c.key === "action"}
							<span class="admin-cell" data-admin-audit-row={auditArea(e.action)}><span class="p-mono">{e.action}</span><span>{target(e) || "The instance"}</span></span>
						{:else if c.key === "actor"}
							{#if e.actor}{e.actor.name}{:else}<span class="p-c3">Someone who left</span>{/if}
						{:else if c.key === "ip"}
							<span class="p-mono p-c2">{e.ip ?? "—"}</span>
						{:else}
							<span class="p-c2">{relativeTime(e.at)}</span>
						{/if}
					{/snippet}
				</Table>
				<div class="admin-table-foot"><span>{showingText(rows.length, events.length, ["change", "changes"])}</span><span class="p-c3">The last 300</span></div>
			</div>
			{#if selected}
				{@const e = selected}
				<AdminDetail title={e.action} onclose={() => (selectedId = null)} data-admin-audit-detail={e.id}>
					<KeyValue
						rows={[
							{ key: "By", value: e.actor?.name ?? "Someone who left" },
							{ key: "Target", value: target(e) || "The instance", mono: !!e.targetId },
							{ key: "From", value: e.ip ?? "Not recorded", mono: !!e.ip },
							{ key: "When", value: new Date(e.at).toLocaleString() },
							{ key: "Id", value: e.id, mono: true },
						]}
					/>
					{#if e.payload}
						<div class="payload">
							<span class="p-field-label">What was sent</span>
							<pre class="p-mono">{JSON.stringify(e.payload, null, 2)}</pre>
						</div>
					{/if}
				</AdminDetail>
			{/if}
		</div>
	{/if}
{/if}

<style>
	.payload {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		padding: 0 var(--s3) var(--s3);
	}
	.payload pre {
		margin: 0;
		max-height: 280px;
		overflow: auto;
		padding: var(--s2);
		border-radius: var(--r-2);
		background: var(--hover);
		font-size: var(--text-sm);
		white-space: pre-wrap;
		word-break: break-word;
	}
</style>
