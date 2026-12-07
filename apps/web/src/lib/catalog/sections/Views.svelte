<script lang="ts">
	import { canvasOps, normalizeComponent, normalizeView } from "@yard/shared/view";
	import { ViewCanvas, ViewCard, ViewFrame, ViewNode, ViewRenderer, ViewStat, ViewSvg, type ViewHost } from "@yard/shared/ui";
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

	/** A mod's named component (`ui` in mod.json) that other views use with `component: { name, with }`. */
	const STAT_ROW = normalizeComponent({ title: "Stat row", params: { opened: { required: true }, closed: { required: true } }, body: [{ grid: { columns: 2, children: [{ stat: { label: "Opened", value: "{{ opened }}", delta: "+4", good: "down" } }, { stat: { label: "Closed", value: "{{ closed }}", delta: "+6" } }] } }] });

	const LAYOUT = normalizeView({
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
	const layoutHost: ViewHost = { onaction: () => {}, component: (name) => (name === "statRow" ? STAT_ROW : null) };

	const SVG = `<svg viewBox="0 0 120 60"><rect x="0" y="0" width="120" height="60" rx="6" fill="surface"/><rect data-each="days" x="{{ 10 + $index * 22 }}" y="{{ 56 - $item.opened * 5 }}" width="14" height="{{ $item.opened * 5 }}" rx="2" fill="accent"/><text x="10" y="12" fill="fg-muted" font-size="8">Opened</text></svg>`;
	const CANVAS_VIEW = normalizeView({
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
						{ shape: "circle", each: "days", x: "$index * 60", y: "112 - $item.closed * 10", r: 4, fill: "accent" },
						{ shape: "text", x: 8, y: 16, text: "Closed per day", fill: "fg-muted", size: 11 },
					],
				},
			},
		],
	});
	const CANVAS = canvasOps(CANVAS_VIEW.body[0]!.shapes as never, { days: DAYS });
	const FRAME = `<div id="out" style="font: 13px system-ui; padding: 12px">Waiting for data…</div><script>yard.on("data", (d) => { document.getElementById("out").textContent = d.days.map((x) => x.day + ": " + x.opened).join(" · "); });<\/script>`;

	const CHAT_VIEW = normalizeView({ title: "Signups this week", slot: "chat.card", data: { total: { value: 412 } }, body: [{ stat: { label: "Signups", value: "{{ total }}", delta: "+12%" } }] });
	let saved = $state(0);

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

<Demo name="ViewLayout" note="Layout nodes: a grid with named areas (one column on a phone), card tones, a section with a subtitle, tabs, and a mod's named component (`component: statRow`) fed its params" column>
	{#snippet children()}
		<div class="w-full max-w-3xl">
			<ViewRenderer view={LAYOUT} scope={{ days: DAYS }} host={layoutHost} />
		</div>
	{/snippet}
</Demo>

<Demo name="ViewStat" note="A stat box: value, label, delta (coloured by whether up is good) and a sparkline">
	{#snippet children()}
		<div class="grid w-full max-w-xl grid-cols-1 gap-3 sm:grid-cols-3">
			<ViewStat label="Opened" value={26} delta="+4" good="down" trend={DAYS.map((d) => d.opened ?? 0)} />
			<ViewStat label="Closed" value={24} delta="+6" trend={DAYS.map((d) => d.closed ?? 0)} caption="This week" />
			<ViewStat label="Spend" value={1284.5} format="money" delta="-3%" />
		</div>
	{/snippet}
</Demo>

<Demo name="ViewSvg" note="SVG written in a view: sanitized (no scripts, links or styles), colours by token name, data-each repeats an element per row">
	{#snippet children()}
		<div class="w-full max-w-sm"><ViewSvg markup={SVG} scope={{ days: DAYS }} title="Opened per day" /></div>
	{/snippet}
</Demo>

<Demo name="ViewCanvas" note="A canvas drawn from declared shapes, no code: a sparkline, a dot per day and a label">
	{#snippet children()}
		<ViewCanvas ops={CANVAS} width={240} height={120} title="Closed per day" background="subtle" />
	{/snippet}
</Demo>

<Demo name="ViewFrame" note="A sandboxed frame (scripts only, no same origin, no network) sent its data by message; it sets its own height" column>
	{#snippet children(theme)}
		<div class="w-full max-w-xl"><ViewFrame html={FRAME} data={{ days: DAYS }} {theme} title="Opened by day" height={60} /></div>
	{/snippet}
</Demo>

<Demo name="ViewCard" note="A view an AI reply drafted, drawn in the chat with Save to mod" column>
	{#snippet children(theme)}
		<div class="w-full max-w-md">
			<ViewCard view={CHAT_VIEW} scope={{ total: 412 }} {theme} onsave={() => (saved += 1)} />
			{#if theme === "light"}<p class="text-small text-fg-muted">Saved {saved} times</p>{/if}
		</div>
	{/snippet}
</Demo>
