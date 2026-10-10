<script lang="ts">
	import { QuickStartRow, StatBlock, StatForm, type StatShowAs } from "@yard/shared/ui";
	import Demo from "../Demo.svelte";

	let note = $state("nothing yet");

	const NUMBER = { viz: "stat" as const, mapping: { value: "signups", label: "label" }, result: { columns: ["signups", "label"], rows: [{ signups: 184, label: "151 the week before" }], truncated: false, durationMs: 12 }, trend: [121, 139, 151, 184], ran: "6m ago" };
	const DAYS = ["10 Sep", "13 Sep", "16 Sep", "19 Sep", "22 Sep", "25 Sep", "28 Sep", "1 Oct", "4 Oct", "7 Oct", "10 Oct"];
	const GRAPH = { viz: "line" as const, mapping: { x: "day", y: ["signups"] }, result: { columns: ["day", "signups"], rows: DAYS.map((day, i) => ({ day, signups: [12, 14, 11, 19, 17, 22, 15, 24, 21, 26, 29][i] })), truncated: false, durationMs: 31 }, ran: "6m ago" };
	const BARS = { viz: "bar" as const, mapping: { x: "plan", y: ["gb"] }, result: { columns: ["plan", "gb"], rows: [{ plan: "Free", gb: 41 }, { plan: "Team", gb: 388 }, { plan: "Business", gb: 912 }], truncated: false, durationMs: 18 }, ran: "1h ago" };
	const TABLE = { viz: "table" as const, mapping: {}, result: { columns: ["Team", "Plan", "Seats"], rows: [{ Team: "Harbor Films", Plan: "Team", Seats: 12 }, { Team: "Lindqvist Studio", Plan: "Free", Seats: 2 }, { Team: "Kestrel Maps", Plan: "Team", Seats: 5 }], truncated: false, durationMs: 9 }, ran: "6m ago" };
	const SQL = "select date_trunc('week', created_at),\n       count(*) as failed\nfrom billing_events\nwhere type = 'payment_failed'\ngroup by 1 order by 1";

	let draft = $state<string | null>(SQL);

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

<Demo name="QuickStartRow" note="a step of the Quick start guide: done (marked from what the workspace holds, no button), the next open step (the page's one primary button), an open step, one whose place is being opened, one that cannot be done right now" column>
	<ul class="m-0 flex w-full max-w-[740px] list-none flex-col p-0">
		<QuickStartRow step="repo" title="Put a repository on a board" done>A repository is on a board. The agent can read it, and projects can get it as a worktree.</QuickStartRow>
		<QuickStartRow step="pin" title="Pin what every project should know" done>2 blocks are pinned. Every chat and every project starts with what is pinned.</QuickStartRow>
		<QuickStartRow step="spec" title="Write a spec and make a project from it" action="Add a spec to Dev" primary onaction={() => (note = "add a spec")}>Collect notes on a board, add a spec block and link them to it. "Write spec" makes the project that does the work.</QuickStartRow>
		<QuickStartRow step="monitors" title="Draft monitors from your repositories" action="Draft monitors" onaction={() => (note = "draft monitors")}>The agent reads the code and puts draft flows, cron monitors and environments on a board. Nothing runs until you turn them on.</QuickStartRow>
		<QuickStartRow step="stats" title="Ask your database a question" action="Connect a database" busy onaction={() => {}}>Connect a PostgreSQL database, read-only, and add a stat to a board: a number, a graph or a table.</QuickStartRow>
		<QuickStartRow step="stats" title="Ask your database a question" action="Add a stat" disabled onaction={() => {}}>Connect a PostgreSQL database, read-only, and add a stat to a board: a number, a graph or a table.</QuickStartRow>
	</ul>
</Demo>
