<script lang="ts">
	/* Email: how this instance sends mail, and the `email_event` log as a table with status, kind and search filters. */
	import { onMount } from "svelte";
	import { Alert, Button, EmptyState, KeyValue, Segmented, Select, Skeleton, Status, Table, type TableColumn, TextField } from "@yard/shared/ui";
	import { admin } from "#lib/admin/admin.svelte.ts";
	import AdminDetail from "#lib/admin/AdminDetail.svelte";
	import { counts, EMAIL_FILTERS, emailKinds, filterEmails, showingText, type EmailFilter } from "#lib/admin/tables.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => void admin.loadEmail());
	const STATUS = { sent: { label: "Sent", tone: "ok" }, failed: { label: "Failed", tone: "danger" }, logged: { label: "Logged", tone: "neutral" } } as const;
	const COLUMNS: TableColumn[] = [
		{ key: "subject", label: "Email" },
		{ key: "kind", label: "Kind", width: "130px" },
		{ key: "status", label: "Status", width: "110px" },
		{ key: "at", label: "When", align: "end", width: "120px" },
	];

	let query = $state(""); // ui-state: the search
	let status = $state<EmailFilter>("all"); // ui-state: the status chip
	let kind = $state(""); // ui-state: the kind filter, "" for any
	let selectedId = $state<string | null>(null); // ui-state: the row the detail shows

	const emails = $derived(admin.email?.emails ?? []);
	const tally = $derived(counts(emails, EMAIL_FILTERS.map((f) => f.value), (e) => e.status));
	const chips = $derived(EMAIL_FILTERS.map((f) => ({ value: f.value, label: `${f.label} ${tally[f.value]}` })));
	const kinds = $derived([{ value: "", label: "Any kind" }, ...emailKinds(emails).map((k) => ({ value: k, label: k }))]);
	const rows = $derived(filterEmails(emails, { query, status, kind }));
	const selected = $derived(rows.find((e) => e.id === selectedId) ?? null);

	async function test() {
		const result = await admin.sendTestEmail();
		if (!result) return toasts.show(admin.error ?? "Could not send", "error");
		toasts.show(result.status === "sent" ? `Sent to ${result.to}` : result.status === "logged" ? "Written to the API log (EMAIL_TRANSPORT is console)" : `Failed: ${result.error}`, result.status === "failed" ? "error" : "default");
	}
</script>

<div class="p-section-head lede-row">
	<p class="p-c2 admin-lede">How this instance sends mail, and the last messages it handled. Their text is never kept here: it holds codes and links.</p>
	<Button variant="secondary" size="sm" loading={admin.busy === "test-email"} onclick={test}>Send me a test email</Button>
</div>
{#if !admin.email}
	<Skeleton width={240} />
{:else}
	{#if !admin.email.delivers}
		<Alert tone="warning" title="Mail is not delivered">EMAIL_TRANSPORT is console: messages are written to the API log. See the Email section of docs/deploy.md.</Alert>
	{/if}
	{#if emails.length === 0}
		<EmptyState size="page" icon="mail" title="No email sent yet">Sign-up codes, invites and security notices show up here.</EmptyState>
	{:else}
		<div class="admin-filters">
			<div class="admin-search"><TextField size="sm" label="Search" placeholder="Search by address, subject or error" value={query} oninput={(v) => (query = v)} /></div>
			<Select size="sm" label="Kind" value={kind} options={kinds} onchange={(v) => (kind = v)} />
			<Segmented size="sm" items={chips} value={status} onchange={(v) => (status = v as EmailFilter)} label="Status" />
		</div>
		{#if rows.length === 0}
			<EmptyState size="page" icon="search" title="No email matches">Try another status, kind or search.</EmptyState>
		{:else}
			<div class={["admin-split", { open: !!selected }]}>
				<div class="p-card admin-table" data-admin-email>
					<Table columns={COLUMNS} {rows} label="Email" selected={selected ? [selected.id] : []} onselect={(id) => (selectedId = selectedId === id ? null : id)}>
						{#snippet cell(e, c)}
							{#if c.key === "subject"}
								<span class="admin-cell" data-admin-email-row={e.status}><span>{e.subject}</span><span>To {e.to}{e.error ? `, ${e.error}` : ""}</span></span>
							{:else if c.key === "kind"}
								<span class="p-mono">{e.kind}</span>
							{:else if c.key === "status"}
								<Status label={STATUS[e.status].label} tone={STATUS[e.status].tone} />
							{:else}
								<span class="p-c2">{relativeTime(e.at)}</span>
							{/if}
						{/snippet}
					</Table>
					<div class="admin-table-foot"><span>{showingText(rows.length, emails.length, ["email", "emails"])}</span><span class="p-c3">The last 200</span></div>
				</div>
				{#if selected}
					{@const e = selected}
					<AdminDetail title={e.subject} onclose={() => (selectedId = null)} data-admin-email-detail={e.id}>
						{#snippet meta()}<Status label={STATUS[e.status].label} tone={STATUS[e.status].tone} />{/snippet}
						<KeyValue
							rows={[
								{ key: "To", value: e.to },
								{ key: "Kind", value: e.kind, mono: true },
								{ key: "Transport", value: e.transport, mono: true },
								{ key: "When", value: new Date(e.at).toLocaleString() },
								...(e.error ? [{ key: "Error", value: e.error }] : []),
								{ key: "Id", value: e.id, mono: true },
							]}
						/>
					</AdminDetail>
				{/if}
			</div>
		{/if}
	{/if}
{/if}

<style>
	.lede-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s3);
	}
</style>
