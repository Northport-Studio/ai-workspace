<script lang="ts">
	import { type AccessColumn, Button, ColumnAccessList, GettingStartedGuide, type GuideGroup, Icon, IconButton, QuickStartRow, StatBlock, StatForm, StatMenu, type StatShowAs } from "@yard/shared/ui";
	import type { DemoTheme } from "../Demo.svelte";
	import Demo from "../Demo.svelte";

	let note = $state("nothing yet");

	const step = (id: string, title: string, text: string, action: string, done = false, primary = false) => ({ id, title, text, done, ...(done ? {} : { action, primary }) });
	const GUIDE: GuideGroup[] = [
		{
			id: "bring",
			title: "Bring things in",
			rows: [
				step("repo", "Connect a repository", "northport/atlas is connected. Agents work in their own branch, never on main.", "Add a repository", true),
				step("context", "Add context", "Your boards hold context. Notes, screenshots, documents and links are what you point an agent at.", "Open Dev", true),
				step("invite", "Invite someone", "Everyone sees the same boards and projects, and can comment and start work.", "Invite", false, true),
			],
		},
		{
			id: "ask",
			title: "Ask for something",
			note: "The same field every time. You choose what comes back.",
			rows: [
				step("work", "Work now", "A fix or a small change. An agent starts at once in its own branch.", "Start a small change"),
				step("spec", "Write a spec", "A larger task. You get a plan to edit before any code is written.", "Plan a task"),
				step("prototype", "Prototype", "Something new. You get screens to review and comment on.", "Mock a screen"),
				step("investigate", "Investigate", "A question about the code. The answer is posted on a board tab, with a chat to go on.", "Ask a question"),
			],
		},
		{
			id: "keep",
			title: "Keep it running",
			rows: [
				step("monitor", "Add a monitor", "A health check, or a flow of API calls, on a schedule.", "Add a check"),
				step("numbers", "Read your numbers", "Stats and charts from your database. Personal fields stay away from the AI.", "Add a source"),
				step("app", "Host an app", "Run what a repository contains on your runner, at an address of its own.", "Add an app"),
			],
		},
	];

	const NUMBER = { viz: "stat" as const, mapping: { value: "signups", label: "label" }, result: { columns: ["signups", "label"], rows: [{ signups: 184, label: "151 the week before" }], truncated: false, durationMs: 12 }, trend: [121, 139, 151, 184], ran: "6m ago" };
	const DAYS = ["10 Sep", "13 Sep", "16 Sep", "19 Sep", "22 Sep", "25 Sep", "28 Sep", "1 Oct", "4 Oct", "7 Oct", "10 Oct"];
	const GRAPH = { viz: "line" as const, mapping: { x: "day", y: ["signups"] }, result: { columns: ["day", "signups"], rows: DAYS.map((day, i) => ({ day, signups: [12, 14, 11, 19, 17, 22, 15, 24, 21, 26, 29][i] })), truncated: false, durationMs: 31 }, ran: "6m ago" };
	const BARS = { viz: "bar" as const, mapping: { x: "plan", y: ["gb"] }, result: { columns: ["plan", "gb"], rows: [{ plan: "Free", gb: 41 }, { plan: "Team", gb: 388 }, { plan: "Business", gb: 912 }], truncated: false, durationMs: 18 }, ran: "1h ago" };
	const TABLE = { viz: "table" as const, mapping: {}, result: { columns: ["Team", "Plan", "Seats"], rows: [{ Team: "Harbor Films", Plan: "Team", Seats: 12 }, { Team: "Lindqvist Studio", Plan: "Free", Seats: 2 }, { Team: "Kestrel Maps", Plan: "Team", Seats: 5 }], truncated: false, durationMs: 9 }, ran: "6m ago" };
	const SQL = "select date_trunc('week', created_at),\n       count(*) as failed\nfrom billing_events\nwhere type = 'payment_failed'\ngroup by 1 order by 1";

	let draft = $state<string | null>(SQL);

	// Insights: a funnel as bars on their side, a table with "Only people" columns, and what the AI may read of them.
	const FUNNEL = { viz: "bar" as const, mapping: { x: "step", y: ["accounts"], horizontal: true }, result: { columns: ["step", "accounts"], rows: [{ step: "Signed up", accounts: 38 }, { step: "Connected a repository", accounts: 24 }, { step: "Created a workspace", accounts: 17 }, { step: "Started work", accounts: 12 }], truncated: false, durationMs: 21 }, ran: "6 minutes ago" };
	const CUSTOMERS = { viz: "table" as const, mapping: {}, result: { columns: ["name", "email", "plan", "country", "created_at"], rows: [{ name: "Dana Example", email: "dana@example.com", plan: "Team", country: "DE", created_at: "10 Oct" }, { name: "Lee Example", email: "lee@example.com", plan: "Team", country: "NO", created_at: "10 Oct" }], truncated: false, durationMs: 9 }, ran: "6 minutes ago", locked: ["name", "email"] };
	let columns = $state<AccessColumn[]>([
		{ name: "name", type: "text", access: "people", detected: "personal" },
		{ name: "email", type: "text", access: "people", detected: "personal" },
		{ name: "plan", type: "text", access: "ai" },
		{ name: "country", type: "text", access: "ai" },
		{ name: "lookup", type: "text", access: "people", note: "Made from what only people read" },
		{ name: "created_at", type: "timestamptz", access: "ai" },
	]);
	const setAccess = (name: string, access: AccessColumn["access"]) => {
		columns = columns.map((column) => (column.name === name ? { ...column, access } : column));
		note = `${name}: ${access === "ai" ? "AI can read" : "Only people"}`;
	};
	let menuAnchor = $state<HTMLElement | null>(null);
	let menuOpen = $state(false);

	const SOURCES = [
		{ id: "a", name: "atlas-production" },
		{ id: "b", name: "atlas-staging" },
	];
	let sourceId = $state("a");
	let question = $state("How much storage does each plan use?");
	let showAs = $state<StatShowAs>("");
</script>

<Demo
	name="StatBlock"
	note="one question to a database, on a board: a number with its earlier values, a line graph, a bar graph, a table; working (what the agent is doing, Open its log, Stop); a query to approve, with the database named and Approve and run; the same while an earlier answer stays above it; the query being edited; an error with Ask the agent to fix it; an error under the last answer; the card gone; loading; nothing asked yet; for someone who may only read"
	surface="canvas"
	column
>
	<div class="flex w-full flex-wrap items-start gap-4">
		<div class="w-[300px] max-w-full"><StatBlock title="New signups, last 7 days" database="atlas-production" answer={NUMBER} canEdit /></div>
		<div class="w-[300px] max-w-full"><StatBlock title="Signups per day, last 30 days" database="atlas-production" answer={GRAPH} canEdit /></div>
		<div class="w-[300px] max-w-full"><StatBlock title="Storage used per plan, GB" database="atlas-production" answer={BARS} canEdit /></div>
		<div class="w-[340px] max-w-full"><StatBlock title="Newest teams" database="atlas-production" answer={TABLE} canEdit /></div>
		<div class="w-[340px] max-w-full">
			<StatBlock title="Storage used per plan" database="atlas-production" working={{ caption: "Reading the schema of atlas-production", since: "20 seconds ago" }} canEdit onlog={() => (note = "open its log")} onstop={() => (note = "stop")} />
		</div>
		<div class="w-[360px] max-w-full">
			<StatBlock title="Failed payments per week" database="atlas-production" proposal={{ sql: SQL, shownAs: "a graph (chosen from the result)" }} canEdit onapprove={() => (note = "approve and run")} onedit={() => (note = "edit the query")} />
		</div>
		<div class="w-[340px] max-w-full">
			<StatBlock title="New signups, last 7 days" database="atlas-production" answer={NUMBER} proposal={{ sql: "select count(*) as signups\nfrom teams\nwhere created_at > now() - interval '14 days'", shownAs: "a number" }} canEdit onapprove={() => (note = "approve the new query")} onedit={() => (note = "edit the query")} />
		</div>
		<div class="w-[360px] max-w-full">
			<StatBlock title="Failed payments per week" database="atlas-production" {draft} canEdit ondraft={(sql) => (draft = sql)} onsave={() => (note = "save and run")} oncancel={() => (note = "cancel the edit")} />
		</div>
		<div class="w-[340px] max-w-full">
			<StatBlock title="Invoices per month" database="atlas-production" error={'relation "invoices" does not exist'} canEdit onlog={() => (note = "open its log")} onfix={() => (note = "ask the agent to fix it")} />
		</div>
		<div class="w-[300px] max-w-full">
			<StatBlock title="New signups, last 7 days" database="atlas-production" answer={NUMBER} error="The database did not answer within 30 seconds." canEdit onlog={() => (note = "open its log")} onfix={() => (note = "ask the agent to fix it")} />
		</div>
		<div class="w-[300px] max-w-full"><StatBlock title="Churn by plan" missing /></div>
		<div class="w-[300px] max-w-full"><StatBlock title="Churn by plan" loading /></div>
		<div class="w-[300px] max-w-full"><StatBlock title="Active teams" database="atlas-production" /></div>
		<div class="w-[340px] max-w-full"><StatBlock title="Failed payments per week" database="atlas-production" proposal={{ sql: SQL, shownAs: "a graph (chosen from the result)" }} /></div>
	</div>
	<span class="text-small text-fg-muted" data-stat-demo-note>Last: {note}</span>
	<!-- As cards of the Insights page: the "Stat" label, a "more" button in every state, bars on their side, locked columns. -->
	<div class="flex w-full flex-wrap items-stretch gap-4" data-demo="insights-cards">
		<div class="min-w-0 max-w-full flex-[3_1_420px]">
			<StatBlock tagged title="Where new accounts stop, this week" database="users, workspaces and projects" answer={FUNNEL} canEdit>
				{#snippet more()}<IconButton label="More for Where new accounts stop, this week" size={28} onclick={() => (note = "more")}><Icon name="dots" size={16} /></IconButton>{/snippet}
			</StatBlock>
		</div>
		<div class="min-w-0 max-w-full flex-[1_1_240px]">
			<StatBlock tagged title="Sign-ups this week" database="users" answer={NUMBER} canEdit>
				{#snippet more()}<IconButton label="More for Sign-ups this week" size={28} onclick={() => (note = "more")}><Icon name="dots" size={16} /></IconButton>{/snippet}
			</StatBlock>
		</div>
		<div class="min-w-0 max-w-full basis-full">
			<StatBlock tagged title="Newest customers" database="users" answer={{ ...CUSTOMERS, locked: columns.filter((column) => column.access === "people").map((column) => column.name) }} canEdit>
				{#snippet more()}<IconButton label="More for Newest customers" size={28} onclick={() => (note = "more")}><Icon name="dots" size={16} /></IconButton>{/snippet}
			</StatBlock>
		</div>
		<div class="min-w-0 max-w-full flex-[3_1_420px]">
			<StatBlock tagged title="Failed payments per week" database="billing_events" proposal={{ sql: SQL, shownAs: "a graph (chosen from the result)" }} canEdit onapprove={() => (note = "approve and run")} onedit={() => (note = "edit the query")}>
				{#snippet more()}<IconButton label="More for Failed payments per week" size={28} onclick={() => (note = "more")}><Icon name="dots" size={16} /></IconButton>{/snippet}
			</StatBlock>
		</div>
	</div>
</Demo>

<Demo name="ColumnAccessList" note="what the AI may read, one row per column: its name and type, why it starts as it does (detected as personal, or made from a column only people read), and the select of AI can read and Only people; a table that is turned off (nothing can be changed)" column>
	<div class="flex w-full flex-wrap items-start gap-6">
		<div class="w-[336px] max-w-full rounded-panel border border-line bg-surface px-3 py-1" data-demo="column-access">
			<ColumnAccessList {columns} label="Columns of Newest customers" onchange={setAccess} />
		</div>
		<div class="w-[336px] max-w-full rounded-panel border border-line bg-surface px-3 py-1">
			<ColumnAccessList columns={columns.slice(0, 3)} label="Columns of a table that is turned off" disabled onchange={() => {}} />
		</div>
	</div>
	<span class="text-small text-fg-muted">Last: {note}</span>
</Demo>

<Demo name="StatMenu" note="a stat's more menu on the Insights page: Edit the query, What the AI may read with one select per result column (the menu stays open while a select is used), and All tables in Settings; a stat that has not run yet">
	{#snippet children(theme: DemoTheme)}
		{#if theme === "light"}
			<span bind:this={menuAnchor} data-demo="stat-menu-open"><Button variant="secondary" onclick={() => (menuOpen = !menuOpen)}>More for Newest customers</Button></span>
			{#if menuOpen}
				<StatMenu anchor={menuAnchor} title="Newest customers" {columns} canEdit onedit={() => (note = "edit the query")} onaccess={setAccess} onsettings={() => (note = "all tables in Settings")} onclose={() => (menuOpen = false)} />
			{/if}
			<span class="text-small text-fg-muted">Last: {note}</span>
		{:else}
			<span class="text-small text-fg-muted">The menu opens from the light copy.</span>
		{/if}
	{/snippet}
</Demo>

<Demo name="StatForm" note="Add, then Stat: the database (or Connect a database), the question, and how to show the answer; with no database connected; Change the question on a stat that exists (its database is fixed); while the question is sent; refused" column>
	<div class="flex w-full flex-wrap items-start gap-6">
		<div class="w-[366px] max-w-full rounded-panel border border-line bg-surface p-4">
			<StatForm sources={SOURCES} {sourceId} {question} {showAs} onsource={(id) => (sourceId = id)} onquestion={(value) => (question = value)} onshowas={(value) => (showAs = value)} onconnect={() => (note = "connect a database")} onsubmit={() => (note = `ask: ${question}`)} />
		</div>
		<div class="w-[366px] max-w-full rounded-panel border border-line bg-surface p-4">
			<StatForm sources={[]} sourceId="" question="" showAs="" onquestion={() => {}} onshowas={() => {}} onconnect={() => (note = "connect a database")} onsubmit={() => {}} />
		</div>
		<div class="w-[366px] max-w-full rounded-panel border border-line bg-surface p-4">
			<StatForm heading="Change the question" sources={SOURCES} sourceId="a" fixedSource question="New signups in the last 14 days" showAs="stat" onquestion={() => {}} onshowas={() => {}} onsubmit={() => (note = "ask again")} />
		</div>
		<div class="w-[366px] max-w-full rounded-panel border border-line bg-surface p-4">
			<StatForm sources={SOURCES} sourceId="a" question="Failed payments per week" showAs="line" busy onquestion={() => {}} onshowas={() => {}} onsubmit={() => {}} />
		</div>
		<div class="w-[366px] max-w-full rounded-panel border border-line bg-surface p-4">
			<StatForm sources={SOURCES} sourceId="a" question="Failed payments per week" showAs="" error="Asking needs an agent account. Connect one under Account settings, Agents." onquestion={() => {}} onshowas={() => {}} onsubmit={() => {}} />
		</div>
	</div>
</Demo>

<Demo name="QuickStartRow" note="a step of the guide, as a row of its list: done (marked from what the workspace holds, no button), the next open step (the guide's one primary button), an open step, one whose place is being opened, one that cannot be done right now" column>
	<ul class="m-0 flex w-full max-w-[740px] list-none flex-col divide-y divide-line rounded-panel border border-line bg-surface p-0">
		<QuickStartRow step="repo" title="Connect a repository" done>northport/atlas is connected. Agents work in their own branch, never on main.</QuickStartRow>
		<QuickStartRow step="invite" title="Invite someone" action="Invite" primary onaction={() => (note = "invite")}>Everyone sees the same boards and projects, and can comment and start work.</QuickStartRow>
		<QuickStartRow step="work" title="Work now" action="Start a small change" onaction={() => (note = "work now")}>A fix or a small change. An agent starts at once in its own branch.</QuickStartRow>
		<QuickStartRow step="numbers" title="Read your numbers" action="Add a source" busy onaction={() => {}}>Stats and charts from your database. Personal fields stay away from the AI.</QuickStartRow>
		<QuickStartRow step="spec" title="Write a spec" action="Plan a task" disabled onaction={() => {}}>A larger task. You get a plan to edit before any code is written.</QuickStartRow>
	</ul>
</Demo>

<Demo name="GettingStartedGuide" note="Getting started, one of each, as Home shows it while the guide is open: the workspace's name, how many of the ten are done, three groups of steps, and Hide the guide. Only the first open step is primary; the second sample is a viewer's (no buttons) with the runner offline" column>
	{#snippet children(theme)}
		<div class="flex w-full max-w-[776px] flex-col gap-10" data-guide-demo={theme}>
			<GettingStartedGuide name="useyard.app" done={2} total={10} groups={GUIDE} onaction={(id) => (note = `guide: ${id}`)} onhide={() => (note = "hide the guide")} />
			<GettingStartedGuide name="useyard.app" done={2} total={10} groups={GUIDE.map((group) => ({ ...group, rows: group.rows.map(({ action: _action, primary: _primary, ...row }) => row) }))} notice="The runner is offline, so boards and projects cannot be changed right now. Those steps open again when it is back." onaction={() => {}} />
		</div>
	{/snippet}
</Demo>
