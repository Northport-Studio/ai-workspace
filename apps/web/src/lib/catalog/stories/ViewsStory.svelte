<script lang="ts">
	/** The view components (what a mod declares) in their states: ready, loading, failed, empty and with long words. */
	import { ViewCanvas, ViewCard, ViewFrame, ViewNode, ViewRenderer, ViewStat, ViewSvg, type ViewHost } from "@yard/shared/ui";
	import { CHARTS, CHAT_VIEW, CHAT_VIEW_LONG, DAYS, FRAME, ISSUES, LONG_ISSUES, STAT_ROW, SVG, SVG_TOO_LONG, TRIAGE, canvasFor } from "../views-demo.ts";

	type Kind = "ViewRenderer" | "ViewNode" | "ViewStat" | "ViewSvg" | "ViewCanvas" | "ViewFrame" | "ViewCard";
	let { kind, state = "ready", save = true }: { kind: Kind; state?: string; save?: boolean } = $props();

	const host: ViewHost = { onaction: () => {}, component: (name) => (name === "statRow" ? STAT_ROW : null) };
	const issues = $derived(state === "empty" ? [] : state === "long text" ? LONG_ISSUES : ISSUES);
	const days = $derived(state === "empty" ? [] : DAYS);
	const scope = $derived({ issues, days, prefs: { status: ["todo", "doing", "done"] }, $selection: [] });
</script>

<div class="flex w-[720px] max-w-full min-w-0 flex-col gap-3" data-views-story={kind} data-views-state={state}>
	{#if kind === "ViewRenderer"}
		<ViewRenderer view={TRIAGE} showTitle {scope} {host} loading={state === "loading"} error={state === "error" ? "Jira answered 401: the connection's token has expired. Connect it again on the mod's setup." : null} />
	{:else if kind === "ViewNode"}
		{#each CHARTS.body as node, i (i)}<ViewNode {node} {scope} {host} />{/each}
	{:else if kind === "ViewStat"}
		<div class="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
			{#if state === "empty"}
				<ViewStat label="Opened" value={null} />
				<ViewStat label="Closed" value="" caption="No readings yet" />
				<ViewStat label="Spend" value={undefined} format="money" />
			{:else if state === "long text"}
				<ViewStat label="Signups from the winter campaign across every country we sell in" value={1284032.75} format="money" delta="+12% against the four weeks before" trend={DAYS.map((d) => d.opened)} caption="Counted when the first invoice is paid, not when the account is made" />
				<ViewStat label="Failed payments" value={0.0425} format="percent" delta={0.012} good="down" />
				<ViewStat label="Busiest day" value="Thursday the 10th of December" format="text" />
			{:else}
				<ViewStat label="Opened" value={26} delta="+4" good="down" trend={DAYS.map((d) => d.opened)} />
				<ViewStat label="Closed" value={24} delta="+6" trend={DAYS.map((d) => d.closed)} caption="This week" href="#ViewStat" />
				<ViewStat label="Spend" value={1284.5} format="money" delta="-3%" />
			{/if}
		</div>
	{:else if kind === "ViewSvg"}
		<div class="w-full max-w-sm"><ViewSvg markup={state === "error" ? SVG_TOO_LONG : SVG} {scope} title="Opened per day" /></div>
	{:else if kind === "ViewCanvas"}
		<ViewCanvas ops={canvasFor(days)} width={240} height={120} title="Closed per day" background="subtle" />
	{:else if kind === "ViewFrame"}
		<ViewFrame html={state === "empty" ? "" : FRAME} data={{ days }} title="Opened by day" height={60} />
	{:else if kind === "ViewCard"}
		<div class="w-full max-w-md">
			<ViewCard view={state === "long text" ? CHAT_VIEW_LONG : CHAT_VIEW} scope={{ total: 412, paid: 0.38 }} onsave={save ? () => {} : undefined} />
		</div>
	{/if}
</div>
