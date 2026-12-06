<script lang="ts">
	import { normalizeView } from "@yard/shared/view";
	import { ViewNode, ViewRenderer, type ViewHost } from "@yard/shared/ui";
	import Demo from "../Demo.svelte";

	let note = $state("nothing yet");
	let selection = $state<Record<string, string[]>>({});
	let prefs = $state<Record<string, unknown>>({ status: ["todo", "doing"] });

	const issue = (id: string, title: string, state: string, due: string, who: string, level: string) => ({ id: `jira.issue:${id}`, kind: "jira.issue", components: { Title: { data: { text: title } }, Status: { data: { state } }, Due: { data: { on: due } }, Assignee: { data: { name: who } }, "jira.Priority": { data: { level } } } });
	const ISSUES = [issue("a", "Refunds fail for EU cards", "todo", "2026-12-20", "Mia Holt", "high"), issue("b", "Slow CSV export", "doing", "2026-12-10", "Sam Ito", "medium"), issue("c", "Old login bug", "done", "2026-11-30", "Mia Holt", "low")];
	const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"].map((day, i) => ({ day, opened: [4, 6, 3, 8, 5][i], closed: [2, 5, 4, 6, 7][i] }));

	const TRIAGE = normalizeView({
		title: "Issues from Jira",
		slot: "project.tab",
		data: { issues: { query: { kind: "jira.issue" } } },
		body: [
			{ row: { align: "between", children: [{ text: { text: "{{ len(issues) }} issues", style: "heading" } }, { filter: { bind: "prefs.status", options: ["todo", "doing", "done"], label: "Status" } }] } },
			{ table: { rows: "issues", select: "multi", columns: [{ field: "Title.text", link: "entity" }, { field: "Status", as: "status" }, { field: "Assignee.name", label: "Assignee", as: "person" }, { field: "Due.on", label: "Due", as: "date" }, { field: "jira.Priority.level", label: "Priority", as: "badge" }], rowActions: [{ action: "jira.issue.move", label: "Done", with: { id: "$row.id", to: "done" } }] } },
			{ toolbar: [{ button: { label: "Start a project from {{ len($selection) }}", action: "core.project.create", with: { from: "$selection" }, needs: "selection", variant: "primary" } }, { button: { label: "Ask an agent", action: "agent:triage", with: { issues: "$selection" }, needs: "selection" } }] },
		],
	});

	const CHARTS = normalizeView({
		title: "This week",
		slot: "home.card",
		data: { days: { value: DAYS } },
		body: [
			{ grid: { columns: 3, children: [{ chart: { chart: "number", title: "Opened", value: "sum(days, 'opened')", delta: "4" } }, { chart: { chart: "number", title: "Closed", value: "sum(days, 'closed')" } }, { progress: { label: "Closed of opened", value: "sum(days, 'closed')", max: "sum(days, 'opened')" } }] } },
			{ split: [{ chart: { chart: "line", title: "Opened and closed", rows: "days", x: "day", y: ["opened", "closed"] } }, { chart: { chart: "bar", title: "Opened by day", rows: "days", x: "day", y: "opened" } }] },
			{ keyvalue: { items: [{ label: "Busiest day", value: "Thu" }, { label: "Spend", value: "1284.5", as: "money" }] } },
			{ empty: { text: "No incidents this week", when: "true" } },
		],
	});

	const statusOf = (row: unknown) => String(((row as { components?: Record<string, { data?: { state?: string } }> }).components?.Status?.data?.state) ?? "");
	const shownIssues = $derived(ISSUES.filter((row) => (prefs.status as string[]).includes(statusOf(row))));

	const host: ViewHost = {
		onaction: (action, args) => (note = `${action.action} ${JSON.stringify(args).slice(0, 120)}`),
		onopen: (row) => (note = `open ${(row as { id?: string }).id ?? row}`),
		get selection() {
			return selection;
		},
		onselect: (source, ids) => (selection = { ...selection, [source]: ids }),
		onbind: (name, value) => (prefs = { ...prefs, [name.replace(/^prefs\./, "")]: value }),
	};
</script>

<Demo name="ViewRenderer" note="A mod's view, declared and not coded: a filter bound to a pref, a table with selection and row actions, buttons that wait for a selection and call another mod's or Yard's action" column>
	{#snippet children(theme)}
		<div class="w-full max-w-3xl">
			<ViewRenderer view={TRIAGE} showTitle scope={{ issues: shownIssues, prefs, $selection: ISSUES.filter((r) => (selection.issues ?? []).includes(r.id)) }} host={theme === "light" ? host : { onaction: () => {} }} />
		</div>
		{#if theme === "light"}<p class="text-small text-fg-muted" data-view-note>Last: {note}</p>{/if}
	{/snippet}
</Demo>

<Demo name="ViewNode" note="Charts, numbers, progress, key values and an empty state, from rows and expressions" column>
	{#snippet children()}
		<div class="flex w-full max-w-3xl flex-col gap-3">
			{#each CHARTS.body as node, i (i)}<ViewNode {node} scope={{ days: DAYS }} host={{ onaction: () => {} }} />{/each}
		</div>
	{/snippet}
</Demo>
