/** Sample views and data for the Views section and its stories: issues from a tracker, a week of counts. */
import { canvasOps, normalizeComponent, normalizeView } from "@yard/shared/view";

const issue = (id: string, title: string, state: string, due: string, who: string, level: string) => ({ id: `jira.issue:${id}`, kind: "jira.issue", components: { Title: { data: { text: title } }, Status: { data: { state } }, Due: { data: { on: due } }, Assignee: { data: { name: who } }, "jira.Priority": { data: { level } } } });
export const ISSUES = [issue("a", "Refunds fail for EU cards", "todo", "2026-12-20", "Mia Holt", "high"), issue("b", "Slow CSV export", "doing", "2026-12-10", "Sam Ito", "medium"), issue("c", "Old login bug", "done", "2026-11-30", "Mia Holt", "low")];
/** One issue whose words run long: a title, an assignee and a priority that do not fit a phone's line. */
export const LONG_ISSUES = [
	issue("d", "Refunds for cards issued in the European Economic Area fail with a 402 when the bank asks for a second factor after the first capture", "doing", "2026-12-20", "Maximiliana Oyelaran-Featherstonehaugh", "highest, blocks the release"),
	...ISSUES,
];
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"].map((day, i) => ({ day, opened: [4, 6, 3, 8, 5][i]!, closed: [2, 5, 4, 6, 7][i]! }));

export const TRIAGE = normalizeView({
	title: "Issues from Jira",
	slot: "project.tab",
	data: { issues: { query: { kind: "jira.issue" } } },
	body: [
		{ row: { align: "between", children: [{ text: { text: "{{ len(issues) }} issues", style: "heading" } }, { filter: { bind: "prefs.status", options: ["todo", "doing", "done"], label: "Status" } }] } },
		{ table: { rows: "issues", select: "multi", empty: "No issues match these filters", columns: [{ field: "Title.text", link: "entity" }, { field: "Status", as: "status" }, { field: "Assignee.name", label: "Assignee", as: "person" }, { field: "Due.on", label: "Due", as: "date" }, { field: "jira.Priority.level", label: "Priority", as: "badge" }], rowActions: [{ action: "jira.issue.move", label: "Done", with: { id: "$row.id", to: "done" } }] } },
		{ toolbar: [{ button: { label: "Start a project from {{ len($selection) }}", action: "core.project.create", with: { from: "$selection" }, needs: "selection", variant: "primary" } }, { button: { label: "Ask an agent", action: "agent:triage", with: { issues: "$selection" }, needs: "selection" } }] },
	],
});

export const CHARTS = normalizeView({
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

/** A mod's named component (`ui` in mod.json) that other views use with `component: { name, with }`. */
export const STAT_ROW = normalizeComponent({ title: "Stat row", params: { opened: { required: true }, closed: { required: true } }, body: [{ grid: { columns: 2, children: [{ stat: { label: "Opened", value: "{{ opened }}", delta: "+4", good: "down" } }, { stat: { label: "Closed", value: "{{ closed }}", delta: "+6" } }] } }] });

export const LAYOUT = normalizeView({
	title: "Release board",
	slot: "home.card",
	data: { days: { value: DAYS } },
	body: [
		{
			grid: {
				areas: ["head head", "chart side"],
				children: [
					{ card: { tone: "accent", area: "head", title: "Release 4.2", subtitle: "Ships Friday", children: [{ component: { name: "statRow", with: { opened: "{{ sum(days, 'opened') }}", closed: "{{ sum(days, 'closed') }}" } } }] } },
					{ section: { area: "chart", title: "Opened by day", subtitle: "This week", children: [{ chart: { chart: "bar", rows: "days", x: "day", y: "opened" } }] } },
					{ stack: { area: "side", children: [{ stat: { label: "Busiest day", value: "Thu", format: "text", caption: "8 opened" } }, { card: { tone: "warning", title: "2 blockers", children: [{ text: "Waiting on the payments review." }] } }] } },
				],
			},
		},
		{ tabs: { tabs: [{ label: "Notes", body: [{ markdown: { text: "Freeze **Thursday** at noon." } }] }, { label: "Owners", body: [{ keyvalue: { items: [{ label: "Release", value: "Mia Holt" }, { label: "QA", value: "Sam Ito" }] } }] }] } },
	],
});

export const SVG = `<svg viewBox="0 0 120 60"><rect x="0" y="0" width="120" height="60" rx="6" fill="surface"/><rect data-each="days" x="{{ 10 + $index * 22 }}" y="{{ 56 - $item.opened * 5 }}" width="14" height="{{ $item.opened * 5 }}" rx="2" fill="accent"/><text x="10" y="12" fill="muted" font-size="8">Opened</text></svg>`;
/** Longer than the sanitizer reads (100 000 characters): the drawing says so instead of showing. */
export const SVG_TOO_LONG = `<svg viewBox="0 0 10 10">${"<g></g>".repeat(15_000)}</svg>`;

export const CANVAS_VIEW = normalizeView({
	title: "Closed per day",
	slot: "home.card",
	body: [
		{
			canvas: {
				width: 240,
				height: 120,
				title: "Closed per day",
				background: "subtle",
				shapes: [
					{ shape: "polyline", points: "spark(pluck(days, 'closed'), 240, 100)", stroke: "ok", lineWidth: 2 },
					{ shape: "circle", each: "days", x: "12 + $index * 54", y: "112 - $item.closed * 10", r: 4, fill: "accent" },
					{ shape: "text", x: 8, y: 16, text: "Closed per day", fill: "muted", size: 11 },
				],
			},
		},
	],
});
export const canvasFor = (days: typeof DAYS) => canvasOps(CANVAS_VIEW.body[0]!.shapes as never, { days });

export const FRAME = `<div id="out" style="font: 13px system-ui; padding: 12px">Waiting for data…</div><script>yard.on("data", (d) => { document.getElementById("out").textContent = d.days.length ? d.days.map((x) => x.day + ": " + x.opened).join(" · ") : "No days yet"; });<\/script>`;

export const CHAT_VIEW = normalizeView({ title: "Signups this week", slot: "chat.card", data: { total: { value: 412 } }, body: [{ stat: { label: "Signups", value: "{{ total }}", delta: "+12%" } }] });
export const CHAT_VIEW_LONG = normalizeView({
	title: "Signups this week by plan, country and the campaign that brought them, compared with the four weeks before",
	slot: "chat.card",
	body: [
		{ grid: { columns: 2, children: [{ stat: { label: "Signups from the winter campaign across every country", value: "{{ total }}", delta: "+12%" } }, { stat: { label: "Paid", value: "{{ paid }}", format: "percent", delta: "-2%" } }] } },
		{ text: { text: "Most came on Thursday after the newsletter; the referral programme brought fewer than last month.", tone: "muted" } },
	],
});
