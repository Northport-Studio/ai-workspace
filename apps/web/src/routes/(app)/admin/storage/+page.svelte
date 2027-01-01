<script lang="ts">
	/*
	 * Storage: the host's buckets as a table, each with a meter of its share of the workspaces placed in a bucket, a
	 * status filter and a search; a row's detail has its settings and actions. Adding and removing go through
	 * `BucketsState` and the buckets panel's actions, as in an organization's settings.
	 */
	import { onMount } from "svelte";
	import { Alert, Button, Checkbox, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, KeyValue, Meter, Modal, Segmented, Select, Skeleton, Status, Table, type TableColumn, TextField } from "@yard/shared/ui";
	import AdminDetail from "#lib/admin/AdminDetail.svelte";
	import Stat from "#lib/admin/Stat.svelte";
	import { BUCKET_FILTERS, bucketShare, bucketStatus, counts, filterBuckets, showingText, type BucketFilter } from "#lib/admin/tables.ts";
	import { BucketsState, PROVIDER_LABEL } from "#lib/state/buckets.svelte.ts";
	import { bucketsPanel } from "#lib/settings/buckets-panel.svelte.ts";

	const buckets = new BucketsState(() => ({ kind: "instance" }));
	const panel = bucketsPanel(() => buckets);
	const act = panel.act;
	onMount(() => void buckets.load());

	const PROVIDERS = Object.entries(PROVIDER_LABEL).map(([value, label]) => ({ value, label }));
	const ENDPOINT: Record<string, string> = { r2: "https://<account-id>.r2.cloudflarestorage.com", s3: "Leave empty for AWS", gcs: "Leave empty for https://storage.googleapis.com (HMAC keys)", s3c: "https://s3.example.com" };
	const STATUS = { default: { label: "Default", tone: "info" }, open: { label: "Takes new", tone: "ok" }, closed: { label: "Closed to new", tone: "neutral" } } as const;
	const COLUMNS: TableColumn[] = [
		{ key: "name", label: "Bucket" },
		{ key: "provider", label: "Provider", width: "130px" },
		{ key: "status", label: "Status", width: "130px" },
		{ key: "share", label: "Workspaces", width: "240px" },
	];

	let query = $state(""); // ui-state: the search
	let status = $state<BucketFilter>("all"); // ui-state: the status chip
	let selectedId = $state<string | null>(null); // ui-state: the row the detail shows

	const all = $derived(buckets.buckets);
	const tally = $derived(counts(all, BUCKET_FILTERS.map((f) => f.value), bucketStatus));
	const chips = $derived(BUCKET_FILTERS.map((f) => ({ value: f.value, label: `${f.label} ${tally[f.value]}` })));
	const rows = $derived(filterBuckets(all, { query, status }));
	const selected = $derived(rows.find((b) => b.id === selectedId) ?? null);
	const placed = $derived(all.reduce((sum, b) => sum + (b.workspaces ?? 0), 0));
	const fallback = $derived(all.find((b) => b.isDefault) ?? null);
	const pct = (v: number) => `${Math.round(v * 100)}%`;
	const workspacesText = (n: number | null) => (n === null ? "Not counted" : `${n} ${n === 1 ? "workspace" : "workspaces"}`);
</script>

<div class="lede-row">
	<p class="p-c2 admin-lede">Buckets every organization can keep workspaces in. A workspace stays in the bucket it was made in until someone moves it.</p>
	<Button variant="secondary" size="sm" disabled={buckets.busy !== null} onclick={() => buckets.openAdd()}>Add bucket</Button>
</div>
{#if buckets.error && !buckets.adding}<Alert tone="danger" title="Storage could not do that">{buckets.error}</Alert>{/if}
{#if !buckets.loaded}
	<Skeleton width={240} />
{:else if all.length === 0}
	<EmptyState size="page" icon="hard-drive" title="No buckets in the registry yet">Add a bucket for workspace files. S3_* in the environment is only for account content (avatars, org images).</EmptyState>
{:else}
	<div class="p-stats" data-admin-storage-stats>
		<Stat label="Buckets" icon="hard-drive" value={String(all.length)} note="{tally.open + tally.default} take new workspaces" />
		<Stat label="Workspaces placed" value={String(placed)} note="in a host bucket" />
		<Stat label="Default" value={fallback?.name ?? "None"} note={fallback ? workspacesText(fallback.workspaces) : "New workspaces need one"} />
	</div>
	<div class="admin-filters">
		<div class="admin-search"><TextField size="sm" label="Search" placeholder="Search by name, bucket or provider" value={query} oninput={(v) => (query = v)} /></div>
		<Segmented size="sm" items={chips} value={status} onchange={(v) => (status = v as BucketFilter)} label="Status" />
	</div>
	{#if rows.length === 0}
		<EmptyState size="page" icon="search" title="No bucket matches">Try another status or search.</EmptyState>
	{:else}
		<div class={["admin-split", { open: !!selected }]}>
			<div class="p-card admin-table" data-admin-storage>
				<Table columns={COLUMNS} {rows} label="Buckets" selected={selected ? [selected.id] : []} onselect={(id) => (selectedId = selectedId === id ? null : id)}>
					{#snippet cell(b, c)}
						{#if c.key === "name"}
							<span class="admin-cell" data-bucket={b.name}><span>{b.name}</span><span class="p-mono">{b.bucket ?? "—"}</span></span>
						{:else if c.key === "provider"}
							{PROVIDER_LABEL[b.provider]}
						{:else if c.key === "status"}
							{@const st = STATUS[bucketStatus(b)]}
							<Status label={st.label} tone={st.tone} />
						{:else}
							{@const share = bucketShare(b, all)}
							<Meter label="Share of placed workspaces in {b.name}" value={placed ? share : null} text="{b.workspaces ?? 0} · {pct(share)}" />
						{/if}
					{/snippet}
				</Table>
				<div class="admin-table-foot"><span>{showingText(rows.length, all.length, ["bucket", "buckets"])}</span></div>
			</div>
			{#if selected}
				{@const b = selected}
				{@const tested = buckets.tested[b.id]}
				<AdminDetail title={b.name} onclose={() => (selectedId = null)} data-admin-bucket-detail={b.name}>
					{#snippet meta()}<Status label={STATUS[bucketStatus(b)].label} tone={STATUS[bucketStatus(b)].tone} />{/snippet}
					<KeyValue
						rows={[
							{ key: "Provider", value: PROVIDER_LABEL[b.provider] },
							{ key: "Bucket", value: b.bucket ?? "—", mono: true },
							{ key: "Endpoint", value: b.endpoint ?? "Provider default", mono: !!b.endpoint },
							{ key: "Region", value: b.region ?? "auto", mono: true },
							{ key: "Access key id", value: b.accessKeyId ?? "—", mono: true },
							{ key: "Secret key", value: b.hasSecret ? "Sealed" : "Missing" },
							{ key: "Workspaces", value: workspacesText(b.workspaces) },
							...(tested ? [{ key: "Last test", value: tested.ok ? "Passed" : `Failed: ${tested.detail ?? "no detail"}` }] : []),
						]}
					/>
					{#snippet actions()}
						{#if !b.isDefault && b.acceptsNew}<Button variant="primary" size="sm" disabled={buckets.busy !== null} onclick={() => act(buckets.update(b, { isDefault: true }), `New workspaces go to ${b.name}`)}>Make default</Button>{/if}
						<Button variant="secondary" size="sm" disabled={buckets.busy !== null} onclick={() => act(buckets.update(b, { acceptsNew: !b.acceptsNew }), b.acceptsNew ? `${b.name} takes no new workspaces` : `${b.name} takes new workspaces`)}>{b.acceptsNew ? "Stop new workspaces" : "Take new workspaces"}</Button>
						<Button variant="secondary" size="sm" loading={buckets.busy === `test:${b.id}`} disabled={buckets.busy !== null} onclick={() => void buckets.test(b)}>Test</Button>
						<Button variant="danger-ghost" size="sm" disabled={buckets.busy !== null || (b.workspaces ?? 0) > 0} onclick={() => (panel.removing = b)}>Remove</Button>
					{/snippet}
				</AdminDetail>
			{/if}
		</div>
	{/if}
{/if}

{#if buckets.adding}
	<Modal width={560} label="Add bucket" onclose={() => buckets.busy !== "add" && (buckets.adding = false)}>
		<form
			class="add-form"
			onsubmit={(event) => {
				event.preventDefault();
				void panel.add();
			}}
		>
			<DialogHeader title="Add bucket" description="The secret key is sealed and never shown again. Use a key that can only read and write this one bucket." />
			<DialogBody>
				<div class="p-form">
					<TextField label="Name people pick it by" placeholder="EU (Frankfurt)" autofocus value={buckets.draft.name} oninput={(v) => (buckets.draft.name = v)} />
					<Select label="Provider" size="md" full value={buckets.draft.provider} options={PROVIDERS} onchange={(v) => (buckets.draft.provider = v as typeof buckets.draft.provider)} />
					<TextField label="Bucket" mono placeholder="northport-yard-eu" value={buckets.draft.bucket} oninput={(v) => (buckets.draft.bucket = v)} />
					<TextField label="Endpoint" mono placeholder={ENDPOINT[buckets.draft.provider]} value={buckets.draft.endpoint ?? ""} oninput={(v) => (buckets.draft.endpoint = v)} />
					<TextField label="Region" mono placeholder="auto" value={buckets.draft.region ?? ""} oninput={(v) => (buckets.draft.region = v)} />
					<TextField label="Access key id" mono autocomplete="off" value={buckets.draft.accessKeyId} oninput={(v) => (buckets.draft.accessKeyId = v)} />
					<TextField label="Secret access key" type="password" mono autocomplete="new-password" value={buckets.draft.secretAccessKey} oninput={(v) => (buckets.draft.secretAccessKey = v)} />
					<Checkbox checked={buckets.draft.isDefault ?? false} label="Default for new workspaces" onchange={(v) => (buckets.draft.isDefault = v)} />
				</div>
				{#if buckets.error}<Alert tone="danger" title="The bucket was not added">{buckets.error}</Alert>{/if}
			</DialogBody>
			<DialogFooter>
				<Button variant="ghost" size="sm" disabled={buckets.busy === "add"} onclick={() => (buckets.adding = false)}>Cancel</Button>
				<Button variant="primary" type="submit" size="sm" loading={buckets.busy === "add"} disabled={!buckets.draft.name.trim() || buckets.draft.bucket.length < 3 || !buckets.draft.accessKeyId || !buckets.draft.secretAccessKey}>Add bucket</Button>
			</DialogFooter>
		</form>
	</Modal>
{/if}

{#if panel.removing}
	<ConfirmDialog
		tone="danger"
		title={`Remove ${panel.removing.name}?`}
		body="Yard forgets this bucket and its key. Nothing in the bucket is deleted."
		confirmLabel="Remove"
		busy={buckets.busy === `remove:${panel.removing.id}`}
		onconfirm={() => void panel.confirmRemove()}
		oncancel={() => (panel.removing = null)}
	/>
{/if}

<style>
	.lede-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s3);
	}
	.add-form {
		display: contents;
	}
</style>
