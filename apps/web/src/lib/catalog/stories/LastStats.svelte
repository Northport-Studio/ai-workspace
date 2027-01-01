<script lang="ts">
	import { Icon, IconButton, StatBlock } from "@yard/shared/ui";

	let {
		variant = "number",
		title = "New signups, last 7 days",
		database = "atlas-production",
		canEdit = true,
		tagged = false,
	}: { variant?: string; title?: string; database?: string; canEdit?: boolean; tagged?: boolean } = $props();

	const NUMBER = { viz: "stat" as const, mapping: { value: "signups", label: "label" }, result: { columns: ["signups", "label"], rows: [{ signups: 184, label: "151 the week before" }], truncated: false, durationMs: 12 }, trend: [121, 139, 151, 184], ran: "6m ago" };
	const DAYS = ["10 Sep", "13 Sep", "16 Sep", "19 Sep", "22 Sep", "25 Sep", "28 Sep", "1 Oct", "4 Oct", "7 Oct", "10 Oct"];
	const GRAPH = { viz: "line" as const, mapping: { x: "day", y: ["signups"] }, result: { columns: ["day", "signups"], rows: DAYS.map((day, i) => ({ day, signups: [12, 14, 11, 19, 17, 22, 15, 24, 21, 26, 29][i] })), truncated: false, durationMs: 31 }, ran: "6m ago" };
	const BARS = { viz: "bar" as const, mapping: { x: "plan", y: ["gb"] }, result: { columns: ["plan", "gb"], rows: [{ plan: "Free", gb: 41 }, { plan: "Team", gb: 388 }, { plan: "Business", gb: 912 }], truncated: false, durationMs: 18 }, ran: "1h ago" };
	const TABLE = { viz: "table" as const, mapping: {}, result: { columns: ["Team", "Plan", "Seats"], rows: [{ Team: "Harbor Films", Plan: "Team", Seats: 12 }, { Team: "Lindqvist Studio", Plan: "Free", Seats: 2 }, { Team: "Kestrel Maps", Plan: "Team", Seats: 5 }], truncated: false, durationMs: 9 }, ran: "6m ago" };
	const SQL = "select date_trunc('week', created_at),\n       count(*) as failed\nfrom billing_events\nwhere type = 'payment_failed'\ngroup by 1 order by 1";


	// Insights: a funnel as bars on their side, a table with "Only people" columns, and what the AI may read of them.
	const FUNNEL = { viz: "bar" as const, mapping: { x: "step", y: ["accounts"], horizontal: true }, result: { columns: ["step", "accounts"], rows: [{ step: "Signed up", accounts: 38 }, { step: "Connected a repository", accounts: 24 }, { step: "Created a workspace", accounts: 17 }, { step: "Started work", accounts: 12 }], truncated: false, durationMs: 21 }, ran: "6 minutes ago" };
	const CUSTOMERS = { viz: "table" as const, mapping: {}, result: { columns: ["name", "email", "plan", "country", "created_at"], rows: [{ name: "Dana Example", email: "dana@example.com", plan: "Team", country: "DE", created_at: "10 Oct" }, { name: "Lee Example", email: "lee@example.com", plan: "Team", country: "NO", created_at: "10 Oct" }], truncated: false, durationMs: 9 }, ran: "6 minutes ago", locked: ["name", "email"] };
	let draft = $state<string | null>(SQL);
	const NEXT = "select count(*) as signups\nfrom teams\nwhere created_at > now() - interval '14 days'";
	const noop = () => {};
</script>

{#snippet more()}<IconButton label="More for {title}" size={28} onclick={noop}><Icon name="ellipsis" size={16} /></IconButton>{/snippet}

<div class="{variant === 'table' || variant === 'customers' || variant === 'funnel' ? 'w-[520px]' : 'w-[360px]'} max-w-full">
	{#if variant === "number"}
		<StatBlock {title} {database} {tagged} answer={NUMBER} {canEdit} more={tagged ? more : undefined} />
	{:else if variant === "graph"}
		<StatBlock {title} {database} {tagged} answer={GRAPH} {canEdit} more={tagged ? more : undefined} />
	{:else if variant === "bars"}
		<StatBlock {title} {database} {tagged} answer={BARS} {canEdit} more={tagged ? more : undefined} />
	{:else if variant === "table"}
		<StatBlock {title} {database} {tagged} answer={TABLE} {canEdit} more={tagged ? more : undefined} />
	{:else if variant === "funnel"}
		<StatBlock {title} {database} {tagged} answer={FUNNEL} {canEdit} more={tagged ? more : undefined} />
	{:else if variant === "customers"}
		<StatBlock {title} {database} {tagged} answer={CUSTOMERS} {canEdit} more={tagged ? more : undefined} />
	{:else if variant === "working"}
		<StatBlock {title} {database} {tagged} working={{ caption: "Reading the schema of " + database, since: "20 seconds ago" }} {canEdit} onlog={noop} onstop={noop} more={tagged ? more : undefined} />
	{:else if variant === "proposal"}
		<StatBlock {title} {database} {tagged} proposal={{ sql: SQL, shownAs: "a graph (chosen from the result)" }} {canEdit} onapprove={noop} onedit={noop} more={tagged ? more : undefined} />
	{:else if variant === "proposal over answer"}
		<StatBlock {title} {database} {tagged} answer={NUMBER} proposal={{ sql: NEXT, shownAs: "a number" }} {canEdit} onapprove={noop} onedit={noop} more={tagged ? more : undefined} />
	{:else if variant === "editing"}
		<StatBlock {title} {database} {tagged} {draft} {canEdit} ondraft={(sql) => (draft = sql)} onsave={noop} oncancel={noop} more={tagged ? more : undefined} />
	{:else if variant === "error"}
		<StatBlock {title} {database} {tagged} error={'relation "invoices" does not exist'} {canEdit} onlog={noop} onfix={noop} more={tagged ? more : undefined} />
	{:else if variant === "error over answer"}
		<StatBlock {title} {database} {tagged} answer={NUMBER} error="The database did not answer within 30 seconds." {canEdit} onlog={noop} onfix={noop} more={tagged ? more : undefined} />
	{:else if variant === "missing"}
		<StatBlock {title} {tagged} missing />
	{:else if variant === "loading"}
		<StatBlock {title} {tagged} loading />
	{:else}
		<StatBlock {title} {database} {tagged} {canEdit} more={tagged ? more : undefined} />
	{/if}
</div>
