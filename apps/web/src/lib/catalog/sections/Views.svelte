<script lang="ts">
	import { ViewCanvas, ViewCard, ViewFrame, ViewNode, ViewRenderer, ViewStat, ViewSvg, type ViewHost } from "@yard/shared/ui";
	import Demo from "../Demo.svelte";
	import { CHARTS, CHAT_VIEW, DAYS, FRAME, ISSUES, LAYOUT, STAT_ROW, SVG, TRIAGE, canvasFor } from "../views-demo.ts";

	let note = $state("nothing yet");
	let selection = $state<Record<string, string[]>>({});
	let prefs = $state<Record<string, unknown>>({ status: ["todo", "doing"] });

	const layoutHost: ViewHost = { onaction: () => {}, component: (name) => (name === "statRow" ? STAT_ROW : null) };
	const CANVAS = canvasFor(DAYS);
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

<Demo name="ViewRenderer" note="A mod's view, declared and not coded: a filter bound to a pref, a table with selection and row actions, buttons that wait for a selection and call another mod's or Yard's action. Loading, failed, empty and long words: its story's All states" column>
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

<Demo name="ViewStat" note="A stat box: value, label, delta (coloured by whether up is good) and a sparkline; a missing value reads None">
	{#snippet children()}
		<div class="grid w-full max-w-xl grid-cols-1 gap-3 sm:grid-cols-3">
			<ViewStat label="Opened" value={26} delta="+4" good="down" trend={DAYS.map((d) => d.opened)} />
			<ViewStat label="Closed" value={24} delta="+6" trend={DAYS.map((d) => d.closed)} caption="This week" />
			<ViewStat label="Spend" value={null} format="money" caption="No invoices yet" />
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
