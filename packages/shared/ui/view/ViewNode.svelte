<script lang="ts">
	/**
	 * One element of a view, and what is inside it. Reads its data from `scope` through the view bindings and gives
	 * every click to `host`. Stateless (AGENTS.md): the only state is which tab is open, marked as UI state.
	 */
	import { actionReady, asAction, bindArgs, formArgs, bindData, bindText, canvasOps, chartData, componentScope, fieldOf, formatValue, run, titleOf, toneOf, type CanvasShape, type ViewAction, type ViewNode } from "../../src/view/index.ts";
	import Avatar from "../Avatar.svelte";
	import Button from "../Button.svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import Toggle from "../Toggle.svelte";
	import EmptyState from "../controls/EmptyState.svelte";
	import Kbd from "../controls/Kbd.svelte";
	import { cx } from "../cx.ts";
	import { toneNamed } from "../tone.ts";
	import BarChart from "../monitors/BarChart.svelte";
	import LineChart from "../monitors/LineChart.svelte";
	import Meter from "../settings/Meter.svelte";
	import Sparkline from "../settings/Sparkline.svelte";
	import StatTile from "../settings/StatTile.svelte";
	import ViewCanvas from "./ViewCanvas.svelte";
	import ViewFrame from "./ViewFrame.svelte";
	import ViewModule from "./ViewModule.svelte";
	import Self from "./ViewNode.svelte";
	import ViewStat from "./ViewStat.svelte";
	import ViewSvg from "./ViewSvg.svelte";
	import type { Scope, ViewHost } from "./host.ts";

	interface Props {
		node: ViewNode;
		scope: Scope;
		host: ViewHost;
		/** How many components deep: a component that uses itself stops here. */
		depth?: number;
	}

	let { node, scope, host, depth = 0 }: Props = $props();

	const p = $derived(node as Record<string, any>);
	const shown = $derived(!node.when || Boolean(run(node.when, scope)));
	const GAP: Record<string, string> = { none: "gap-0", xs: "gap-1", sm: "gap-2", md: "gap-3", lg: "gap-5" };
	const TEXT: Record<string, string> = { display: "text-display font-semibold", title: "text-h2 font-semibold", heading: "text-h3 font-medium", body: "text-(length:--text-md)/(--lh)", small: "text-(length:--text-sm)/(--lh)", mono: "font-mono text-(length:--text-sm)/(--lh)", muted: "text-(length:--text-sm)/(--lh) text-(--text-2)" };
	const TONE: Record<string, string> = { default: "text-fg", muted: "text-(--text-2)", info: "text-info-text", success: "text-ok-text", warning: "text-warn-text", danger: "text-danger-text", accent: "text-accent-text" };
	const WEIGHT: Record<string, string> = { regular: "font-normal", medium: "font-medium", semibold: "font-semibold", bold: "font-bold" };
	const FONT: Record<string, string> = { system: "font-sans", product: "font-sans", mono: "font-mono", serif: "font-serif" };
	type Tone = "neutral" | "info" | "ok" | "warn" | "danger";

	const CARD_TONE: Record<string, string> = { default: "border-line bg-(--panel)", subtle: "border-line bg-(--panel)", accent: "border-accent bg-(--accent-soft)", info: "border-line bg-info-bg", success: "border-line bg-ok-bg", warning: "border-line bg-warn-bg", danger: "border-line bg-danger-bg" };

	let tab = $state(0); // ui-state: which tab is open; no data lives here

	/** `"1:2"` as grid columns; equal parts when there is no ratio. */
	const splitColumns = (ratio: string | undefined, count: number) => (ratio ? ratio.split(":").map((n) => `minmax(0,${Number(n) || 1}fr)`) : Array.from({ length: Math.max(1, count) }, () => "minmax(0,1fr)")).join(" ");
	const areaColumns = (areas: string[]) => `repeat(${areas[0]!.trim().split(/\s+/).length}, minmax(0,1fr))`;

	/** A form's values, read from the form itself when it is sent: the fields keep them, not this component. */
	const formValues = (el: HTMLFormElement, fields: { name: string; input: string }[]) => {
		const data = new FormData(el);
		return Object.fromEntries(fields.map((f) => [f.name, f.input === "multiselect" ? data.getAll(f.name).map(String) : f.input === "toggle" ? data.has(f.name) : String(data.get(f.name) ?? "")]));
	};

	const rowsOf = (src: unknown): unknown[] => {
		const v = typeof src === "string" ? bindData(src, scope) : src;
		return Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
	};
	const rowId = (row: unknown, i: number): string => String((row as { id?: unknown })?.id ?? i);
	const selectedIn = (source: string): string[] => host.selection?.[source] ?? [];
	const cell = (row: unknown, field: string, as: string | undefined): string => {
		const value = fieldOf(row, field);
		if (as === "money" || as === "number" || as === "percent" || as === "bytes" || as === "relative" || as === "date") return formatValue(value, as);
		if (as === "tags" && Array.isArray((value as { tags?: unknown })?.tags)) return ((value as { tags: string[] }).tags ?? []).join(", ");
		if (Array.isArray(value)) return value.filter((one) => typeof one === "string" || typeof one === "number").join(", ");
		if (value && typeof value === "object") return String((value as { text?: unknown; label?: unknown; state?: unknown; on?: unknown }).text ?? (value as { label?: unknown }).label ?? (value as { state?: unknown }).state ?? (value as { on?: unknown }).on ?? "");
		return value === undefined || value === null ? "" : String(value);
	};
	const statusOf = (value: unknown): { label: string; tone: Tone } => {
		const v = value as { state?: string; label?: string; tone?: string } | string | null | undefined;
		if (v && typeof v === "object") return { label: v.label ?? humanize(v.state ?? ""), tone: toneNamed(v.tone) ?? toneOf(v.state) };
		return { label: humanize(String(v ?? "")), tone: toneOf(v) };
	};
	const humanize = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/[_-]/g, " ") : "");
	const call = (raw: string | ViewAction, extra: Record<string, unknown> = {}) => {
		const action = asAction(raw);
		const local = { ...scope, ...extra };
		if (!actionReady(action, local)) return;
		host.onaction(action, bindArgs(action.with ?? (extra.$row ? { row: "$row" } : {}), local));
	};
	const toggleRow = (source: string, id: string, mode: "one" | "multi") => {
		const now = selectedIn(source);
		host.onselect?.(source, now.includes(id) ? now.filter((x) => x !== id) : mode === "one" ? [id] : [...now, id]);
	};
	const numbersOf = (src: string | undefined, field: string | undefined): number[] => (src ? rowsOf(src).map((v) => Number(field ? fieldOf(v, field) : v)).filter(Number.isFinite) : []);
</script>

{#snippet kids(list: ViewNode[] | undefined, at: Scope = scope)}
	{#each list ?? [] as child, i (i)}<Self node={child} scope={at} {host} {depth} />{/each}
{/snippet}

{#snippet areaKids(list: ViewNode[] | undefined)}
	{#each list ?? [] as child, i (i)}<div class="min-w-0 @min-[40rem]:[grid-area:var(--area)]" style={child.area ? `--area:${child.area}` : undefined}><Self node={child} {scope} {host} {depth} /></div>{/each}
{/snippet}

{#snippet actionButton(raw: string | ViewAction, extra: Record<string, unknown>, variant: "primary" | "secondary" | "ghost" | "danger" = "secondary")}
	{@const action = asAction(raw)}
	<Button size="sm" {variant} disabled={!actionReady(action, { ...scope, ...extra })} loading={host.busy?.has(action.action)} title={action.confirm ? "Asks first" : undefined} onclick={() => call(action, extra)} data-view-action={action.action}>
		{bindText(action.label ?? humanize(action.action.split(/[.:]/).at(-1) ?? action.action), { ...scope, ...extra })}
	</Button>
{/snippet}

{#if shown}
	{#if node.type === "stack"}
		<div class={cx("flex min-w-0 flex-col", GAP[p.gap ?? "sm"])}>{@render kids(node.children)}</div>
	{:else if node.type === "row" || node.type === "toolbar"}
		<div class={cx("flex min-w-0 items-center", node.type === "toolbar" || p.wrap !== false ? "flex-wrap" : "", GAP[p.gap ?? "sm"], p.align === "between" ? "justify-between" : p.align === "end" ? "justify-end" : p.align === "center" ? "justify-center" : "")} role={node.type === "toolbar" ? "toolbar" : undefined}>{@render kids(node.children)}</div>
	{:else if node.type === "grid" && p.areas}
		<!-- Named areas from a container 40rem wide; narrower (a phone, a side pane), one column in the written order. -->
		<div class="@container min-w-0">
			<div class={cx("grid min-w-0 @min-[40rem]:[grid-template-areas:var(--areas)] @min-[40rem]:[grid-template-columns:var(--cols)]", GAP[p.gap ?? "md"])} style={`--areas:${p.areas.map((row: string) => `"${row.trim()}"`).join(" ")};--cols:${areaColumns(p.areas)}`} data-view-grid-areas>{@render areaKids(node.children)}</div>
		</div>
	{:else if node.type === "grid"}
		<div class={cx("grid min-w-0", GAP[p.gap ?? "md"])} style={`grid-template-columns: repeat(auto-fit, minmax(min(100%, ${p.min ?? (p.columns ? `max(${Math.floor(100 / p.columns) - 4}%, 8rem)` : "14rem")}), 1fr))`}>{@render kids(node.children)}</div>
	{:else if node.type === "card"}
		<div class={cx("flex min-w-0 flex-col gap-2 rounded-(--r-3) border p-3", CARD_TONE[p.tone ?? "default"])}>
			{#if p.title}<div class="flex flex-col"><span class="text-(length:--text-md)/(--lh) font-medium">{bindText(p.title, scope)}</span>{#if p.subtitle}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{bindText(p.subtitle, scope)}</span>{/if}</div>{/if}
			{@render kids(node.children)}
		</div>
	{:else if node.type === "section"}
		{#if p.title && p.collapsible}
			<!-- Folding is the browser's own (<details>): nothing to keep here. -->
			<details class="group flex min-w-0 flex-col gap-2" open={!p.collapsed}>
				<summary class="flex cursor-pointer list-none flex-col text-left text-(length:--text-sm)/(--lh) font-medium text-(--text-2) hover:text-fg"><span><span class="inline-block transition-transform group-open:rotate-90" aria-hidden="true">▸</span> {bindText(p.title, scope)}</span>{#if p.subtitle}<span class="font-normal">{bindText(p.subtitle, scope)}</span>{/if}</summary>
				<div class="mt-2 flex min-w-0 flex-col gap-2">{@render kids(node.children)}</div>
			</details>
		{:else}
			<section class="flex min-w-0 flex-col gap-2">
				{#if p.title}<div class="flex flex-col"><h3 class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{bindText(p.title, scope)}</h3>{#if p.subtitle}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{bindText(p.subtitle, scope)}</span>{/if}</div>{/if}
				{@render kids(node.children)}
			</section>
		{/if}
	{:else if node.type === "split"}
		<!-- Side by side from a container 40rem wide, sized by the ratio; stacked below that. -->
		<div class="@container min-w-0">
			<div class="grid min-w-0 gap-3 @min-[40rem]:[grid-template-columns:var(--split)]" style={`--split:${splitColumns(p.ratio, node.children?.length ?? 2)}`} data-view-split>{@render kids(node.children)}</div>
		</div>
	{:else if node.type === "tabs"}
		<div class="flex min-w-0 flex-col gap-2">
			<div class="flex gap-1 overflow-x-auto border-b border-line" role="tablist">
				{#each p.tabs as t, i (i)}<button type="button" role="tab" aria-selected={tab === i} class={cx("-mb-px whitespace-nowrap border-b-2 px-2 py-1 text-(length:--text-sm)/(--lh)", tab === i ? "border-accent text-fg" : "border-transparent text-(--text-2) hover:text-fg")} onclick={() => (tab = i)}>{bindText(t.label, scope)}</button>{/each}
			</div>
			<div role="tabpanel">{@render kids(p.tabs[tab]?.body)}</div>
		</div>
	{:else if node.type === "divider"}
		<hr class="border-line" />
	{:else if node.type === "spacer"}
		<div class={({ xs: "h-1", sm: "h-2", md: "h-4", lg: "h-6", xl: "h-10" } as Record<string, string>)[p.size ?? "md"]}></div>
	{:else if node.type === "text"}
		<p class={cx("min-w-0 break-words", TEXT[p.style ?? "body"], TONE[p.tone ?? "default"], p.weight && WEIGHT[p.weight], p.font && FONT[p.font], p.align === "center" ? "text-center" : p.align === "end" ? "text-right" : "")}>{bindText(p.text, scope)}</p>
	{:else if node.type === "markdown"}
		{#if host.markdown}<div class="prose-view min-w-0 text-(length:--text-md)/(--lh)">{@html host.markdown(bindText(p.text, scope))}</div>{:else}<p class="whitespace-pre-wrap text-(length:--text-md)/(--lh)">{bindText(p.text, scope)}</p>{/if}
	{:else if node.type === "code"}
		<pre class="overflow-x-auto rounded-(--r-2) border border-line bg-(--panel) p-2 font-mono text-(length:--text-sm)/(--lh)"><code>{bindText(p.text, scope)}</code></pre>
	{:else if node.type === "kbd"}
		<Kbd>{p.text}</Kbd>
	{:else if node.type === "table"}
		{@const rows = rowsOf(p.rows)}
		{@const mode = p.select ?? "none"}
		{#if !rows.length}
			<EmptyState>{bindText(p.empty ?? "Nothing here yet", scope)}</EmptyState>
		{:else}
			{@const cards = p.mobile?.as !== "table"}
			{@const cardColumns = p.mobile?.fields?.length ? p.columns.filter((col: { field: string }) => p.mobile.fields.includes(col.field)) : p.columns}
			{#snippet tableCell(row: unknown, col: { field: string; as?: string; link?: string; labels?: Record<string, string> })}
				{#if col.as === "status"}
					{@const st = statusOf(fieldOf(row, col.field))}
					{#if st.label}<Status label={st.label} tone={st.tone} variant="plain" />{/if}
				{:else if col.as === "person"}
					{@const name = cell(row, col.field, "text")}
					{#if name}<span class="inline-flex items-center gap-1.5"><Avatar {name} size={18} />{name}</span>{/if}
				{:else if col.labels}
					{@const value = cell(row, col.field, "text")}
					{#if col.as === "badge" && value}<Tag>{col.labels[value] ?? value}</Tag>{:else}{col.labels[value] ?? value}{/if}
				{:else if col.as === "badge"}
					{#if cell(row, col.field, "text")}<Tag>{cell(row, col.field, "text")}</Tag>{/if}
				{:else if col.link === "entity" && host.onopen}
					<button type="button" class="text-left text-fg underline-offset-2 hover:underline" onclick={() => host.onopen?.(row)}>{cell(row, col.field, col.as)}</button>
				{:else if col.link === "href"}
					<a class="text-accent-text underline-offset-2 hover:underline" href={cell(row, col.field, "text")} rel="noopener noreferrer" target="_blank">{cell(row, col.field, "text")}</a>
				{:else}
					{cell(row, col.field, col.as)}
				{/if}
			{/snippet}
			<!-- In a narrow pane (a phone), each row is a card: its first field as the title, the rest under it, unless the view keeps the table (`mobile: { as: table }`). -->
			<div class="@container min-w-0">
			{#if cards}
				<ul class="m-0 hidden list-none flex-col gap-2 p-0 @max-[480px]:flex" data-view-cards>
					{#each rows as row, i (rowId(row, i))}
						{@const id = rowId(row, i)}
						{@const [head, ...rest] = cardColumns}
						<li class={cx("flex flex-col gap-1.5 rounded-(--r-3) border border-line p-3", selectedIn(p.rows).includes(id) ? "bg-(--accent-soft)" : "bg-(--panel)")}>
							<div class="flex min-h-11 items-center gap-2">
								{#if mode !== "none"}<input class="size-5 flex-none" type={mode === "one" ? "radio" : "checkbox"} aria-label={`Select ${titleOf(row)}`} checked={selectedIn(p.rows).includes(id)} onchange={() => toggleRow(p.rows, id, mode)} />{/if}
								<span class="min-w-0 flex-1 text-(length:--text-md)/(--lh) font-medium">{#if head}{@render tableCell(row, head)}{/if}</span>
							</div>
							{#if rest.length}
								<dl class="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-(length:--text-sm)/(--lh)">
									{#each rest as col (col.field)}
										<dt class="text-(--text-2)">{col.label ?? humanize(col.field.split(".").at(-1) ?? col.field)}</dt>
										<dd class="m-0 min-w-0 break-words">{@render tableCell(row, col)}</dd>
									{/each}
								</dl>
							{/if}
							{#if p.rowActions?.length}<div class="flex flex-wrap gap-1">{#each p.rowActions as ra, j (j)}{@render actionButton(ra, { $row: row, $selection: [row] }, "ghost")}{/each}</div>{/if}
						</li>
					{/each}
				</ul>
			{/if}
			<div class={cx("min-w-0 overflow-x-auto rounded-(--r-3) border border-line", cards && "@max-[480px]:hidden")}>
				<table class="w-full text-(length:--text-sm)/(--lh)">
					<thead class="bg-(--panel) text-left text-(--text-2)">
						<tr>
							{#if mode !== "none"}<th class="w-8 px-2 py-1.5"><span class="sr-only">Select</span></th>{/if}
							{#each p.columns as col (col.field)}<th class={cx("px-2 py-1.5 font-medium", col.align === "end" ? "text-right" : "")} style={col.width ? `width:${col.width}` : undefined}>{col.label ?? humanize(col.field.split(".")[col.field.split(".").length > 1 && /^[A-Z]/.test(col.field) ? 0 : col.field.split(".").length - 1] ?? col.field)}</th>{/each}
							{#if p.rowActions?.length}<th class="px-2 py-1.5"><span class="sr-only">Actions</span></th>{/if}
						</tr>
					</thead>
					<tbody>
						{#each rows as row, i (rowId(row, i))}
							{@const id = rowId(row, i)}
							<tr class={cx("border-t border-line", selectedIn(p.rows).includes(id) ? "bg-(--accent-soft)" : "hover:bg-(--hover)")}>
								{#if mode !== "none"}<td class="px-2 py-1.5"><input type={mode === "one" ? "radio" : "checkbox"} aria-label={`Select ${titleOf(row)}`} checked={selectedIn(p.rows).includes(id)} onchange={() => toggleRow(p.rows, id, mode)} /></td>{/if}
								{#each p.columns as col (col.field)}
									<td class={cx("px-2 py-1.5", col.align === "end" ? "text-right tabular-nums" : "")}>{@render tableCell(row, col)}</td>
								{/each}
								{#if p.rowActions?.length}
									<td class="px-2 py-1"><div class="flex justify-end gap-1">{#each p.rowActions as ra, j (j)}{@render actionButton(ra, { $row: row, $selection: [row] }, "ghost")}{/each}</div></td>
								{/if}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			</div>
			{#if mode === "multi" && selectedIn(p.rows).length}<p class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-view-selection>{selectedIn(p.rows).length} selected</p>{/if}
		{/if}
	{:else if node.type === "list"}
		{@const rows = rowsOf(p.rows)}
		{#if !rows.length}
			<EmptyState>{bindText(p.empty ?? "Nothing here yet", scope)}</EmptyState>
		{:else}
			<ul class="flex min-w-0 flex-col">
				{#each rows as row, i (rowId(row, i))}
					{@const st = p.status ? statusOf(fieldOf(row, p.status)) : null}
					<li class="flex min-w-0 items-center gap-2 rounded-(--r-2) px-1.5 py-1 hover:bg-(--hover)" draggable={host.ondragrow ? "true" : undefined} ondragstart={host.ondragrow ? (event) => host.ondragrow?.(row, event.dataTransfer) : undefined} data-view-row>
						{#if st?.label}<Status label={st.label} tone={st.tone} variant="icon" />{/if}
						<button type="button" class="flex min-w-0 flex-1 flex-col text-left" onclick={() => host.onopen?.(row)}>
							<span class="truncate text-(length:--text-sm)/(--lh)">{p.title ? cell(row, p.title, "text") : titleOf(row)}</span>
							{#if p.subtitle && cell(row, p.subtitle, "text")}<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{cell(row, p.subtitle, "text")}</span>{/if}
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	{:else if node.type === "board"}
		{@const rows = rowsOf(p.rows)}
		<div class="flex min-w-0 gap-3 overflow-x-auto">
			{#each p.columns as column (column)}
				{@const inColumn = rows.filter((row) => cell(row, p.by, "text") === column)}
				<div class="flex w-56 flex-none flex-col gap-1.5 rounded-(--r-3) bg-(--panel) p-2">
					<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{humanize(column)} · {inColumn.length}</span>
					{#each inColumn as row, i (rowId(row, i))}<button type="button" class="rounded-(--r-2) border border-line bg-(--panel) p-2 text-left text-(length:--text-sm)/(--lh) hover:bg-(--hover)" onclick={() => host.onopen?.(row)}>{p.title ? cell(row, p.title, "text") : titleOf(row)}</button>{/each}
				</div>
			{/each}
		</div>
	{:else if node.type === "keyvalue"}
		<dl class="grid min-w-0 grid-cols-[minmax(6rem,auto)_1fr] gap-x-4 gap-y-1 text-(length:--text-sm)/(--lh)">
			{#each p.items as item (item.label)}
				{@const value = bindData(item.value, scope)}
				<dt class="text-(--text-2)">{item.label}</dt>
				<dd class="min-w-0 break-words">{item.as && item.as !== "text" ? formatValue(value, item.as) : (value ?? bindText(item.value, scope))}</dd>
			{/each}
		</dl>
	{:else if node.type === "tree"}
		{#snippet branch(rows: unknown[], depth: number)}
			<ul class={cx("flex flex-col", depth ? "ml-4 border-l border-line pl-2" : "")}>
				{#each rows as row, i (rowId(row, i))}
					<li class="flex flex-col"><button type="button" class="rounded-(--r-2) px-1 py-0.5 text-left text-(length:--text-sm)/(--lh) hover:bg-(--hover)" onclick={() => host.onopen?.(row)}>{cell(row, p.title, "text")}</button>{#if p.children && depth < 8}{@render branch(rowsOf(fieldOf(row, p.children)), depth + 1)}{/if}</li>
				{/each}
			</ul>
		{/snippet}
		{@render branch(rowsOf(p.rows), 0)}
	{:else if node.type === "timeline"}
		<ol class="flex min-w-0 flex-col gap-2 border-l border-line pl-3">
			{#each rowsOf(p.rows) as row, i (rowId(row, i))}
				<li class="flex flex-col"><span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{formatValue(fieldOf(row, p.at), "datetime")}</span><span class="text-(length:--text-sm)/(--lh)">{cell(row, p.title, "text")}</span></li>
			{/each}
		</ol>
	{:else if node.type === "chart"}
		{@const fmt = (v: number) => formatValue(v, p.format ?? "number")}
		{@const title = p.title ? bindText(p.title, scope) : ""}
		<figure class="flex min-w-0 flex-col gap-1">
			{#if title && p.chart !== "number"}<figcaption class="text-(length:--text-sm)/(--lh) font-medium">{title}</figcaption>{/if}
			{#if p.chart === "number"}
				{@const value = bindData(p.value, scope)}
				{@const delta = p.delta ? bindData(p.delta, scope) : undefined}
				<StatTile label={title || "Value"} value={typeof value === "number" ? fmt(value) : String(value ?? "None")} detail={typeof delta === "number" ? `${delta >= 0 ? "↑" : "↓"} ${fmt(Math.abs(delta))}` : undefined} />
			{:else}
				{@const data = chartData(rowsOf(p.rows), p.x, p.y)}
				{#if !data.labels.length}
					<EmptyState>No data yet</EmptyState>
				{:else if p.chart === "bar" || p.chart === "stacked" || p.chart === "funnel" || p.chart === "heatmap"}
					<BarChart labels={data.labels} values={data.series[0]?.values ?? []} label={title || "Chart"} format={fmt} height={p.height} />
				{:else if p.chart === "sparkline"}
					<Sparkline points={(data.series[0]?.values ?? []).map((v) => v ?? 0)} label={title || "Trend"} format={fmt} />
				{:else if p.chart === "pie" || p.chart === "donut"}
					{@const values = (data.series[0]?.values ?? []).map((v) => Math.max(0, v ?? 0))}
					{@const total = values.reduce((a, b) => a + b, 0) || 1}
					<div class="flex flex-col gap-1">
						{#each data.labels as lbl, i (i)}
							<div class="flex items-center gap-2 text-(length:--text-sm)/(--lh)"><span class="w-24 truncate">{lbl}</span><Meter label={lbl} value={values[i]! / total} text={`${fmt(values[i]!)} · ${Math.round((values[i]! / total) * 100)}%`} /></div>
						{/each}
					</div>
				{:else if p.chart === "table"}
					<table class="w-full text-(length:--text-sm)/(--lh)"><tbody>{#each data.labels as lbl, i (i)}<tr class="border-t border-line"><td class="py-1">{lbl}</td>{#each data.series as s (s.name)}<td class="py-1 text-right tabular-nums">{s.values[i] === null ? "" : fmt(s.values[i]!)}</td>{/each}</tr>{/each}</tbody></table>
				{:else}
					<LineChart labels={data.labels} series={data.series} label={title || "Chart"} format={fmt} height={p.height} />
				{/if}
			{/if}
			{#if p.snapshotAt}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">As of {formatValue(p.snapshotAt, "datetime")}</span>{/if}
		</figure>
	{:else if node.type === "status"}
		{@const st = statusOf(bindData(p.value, scope) ?? p.value)}
		<Status label={p.label ? bindText(p.label, scope) : st.label} tone={p.tone ? (toneNamed(bindText(p.tone, scope)) ?? st.tone) : st.tone} variant="chip" />
	{:else if node.type === "badge"}
		<Tag>{bindText(p.text, scope)}</Tag>
	{:else if node.type === "progress" || node.type === "meter"}
		{@const value = Number(bindData(p.value, scope) ?? 0)}
		{@const max = Number(p.max ? bindData(p.max, scope) : node.type === "progress" ? 100 : 1) || 1}
		<Meter label={p.label ? bindText(p.label, scope) : "Progress"} showLabel={!!p.label} value={Math.max(0, Math.min(1, value / max))} text={node.type === "progress" ? `${Math.round((value / max) * 100)}%` : formatValue(value, "number")} />
	{:else if node.type === "avatar"}
		<Avatar name={bindText(p.name, scope)} size={p.size ?? 24} />
	{:else if node.type === "person"}
		{@const name = String(bindData(p.value, scope) ?? p.value)}
		<span class="inline-flex items-center gap-1.5 text-(length:--text-sm)/(--lh)"><Avatar {name} size={18} />{name}</span>
	{:else if node.type === "date"}
		{@const value = bindData(p.value, scope) ?? p.value}
		<time class="text-(length:--text-sm)/(--lh) text-(--text-2)" datetime={String(value)} title={formatValue(value, "datetime")}>{formatValue(value, p.as ?? "date")}</time>
	{:else if node.type === "image"}
		<img class="max-w-full rounded-(--r-2) border border-line object-contain" src={bindText(p.src, scope)} alt={p.alt ?? ""} style={p.height ? `max-height:${p.height}px` : undefined} loading="lazy" />
	{:else if node.type === "file" || node.type === "embed"}
		{@const ref = bindData(p.ref, scope) ?? p.ref}
		<button type="button" class="flex min-w-0 items-center gap-2 rounded-(--r-3) border border-line bg-(--panel) p-2 text-left text-(length:--text-sm)/(--lh) hover:bg-(--hover)" onclick={() => host.onopen?.(ref)}>{p.label ? bindText(p.label, scope) : titleOf(ref) || String(ref)}</button>
	{:else if node.type === "frame"}
		{@const src = p.src ? bindText(p.src, scope) : null}
		{@const fileHtml = src ? (host.frameHtml?.(src) ?? null) : null}
		{@const script = src && fileHtml == null ? host.frameScript?.(src) : null}
		{#if p.html || fileHtml != null || script}
			<!-- Only what `data` names is sent; without it, the view's data (never the host or the session). -->
			<div class={["flex min-w-0 flex-col gap-1", p.fill && "h-full min-h-0 flex-1"]}>
				<ViewFrame {script} html={fileHtml ?? p.html} data={p.data ? run(p.data, scope) : scope} network={host.frameNetwork ?? []} theme={host.theme ?? "light"} title={p.title ?? "Custom element"} height={p.height ?? 240} fill={p.fill ?? false} api={host.frameApi} oncall={(action, args) => call({ action, with: args })} kv={host.kv} />
				{#if !p.fill}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Drawn by the {p.html ? "view" : "mod"} in a sandbox</span>{/if}
			</div>
		{:else}
			<EmptyState>This element's file is not in the mod.</EmptyState>
		{/if}
	{:else if node.type === "stat"}
		{@const value = bindData(p.value, scope)}
		{@const delta = p.delta ? bindData(p.delta, scope) : undefined}
		<ViewStat label={bindText(p.label, scope)} value={value ?? bindText(p.value, scope)} format={p.format} delta={delta ?? (p.delta ? bindText(p.delta, scope) : undefined)} good={p.good} trend={numbersOf(p.trend, p.trendField)} caption={p.caption ? bindText(p.caption, scope) : undefined} href={p.href ? bindText(p.href, scope) : undefined} />
	{:else if node.type === "svg"}
		<ViewSvg markup={p.markup} {scope} title={p.title} width={p.width} height={p.height} />
	{:else if node.type === "canvas"}
		<ViewCanvas ops={canvasOps(p.shapes as CanvasShape[], scope)} width={p.width ?? 300} height={p.height ?? 150} title={p.title} background={p.background} />
	{:else if node.type === "module"}
		<ViewModule src={p.src} found={host.module?.(p.src, bindArgs(p.with ?? {}, scope)) ?? null} />
	{:else if node.type === "component"}
		{@const def = depth < 8 ? host.component?.(p.name) : null}
		{#if def}
			<!-- A component sees only its params: what the view passed (bound here) and its defaults. -->
			{@const made = componentScope(def, bindArgs(p.with ?? {}, scope))}
			{#if made.missing.length}
				<EmptyState>{p.name} needs {made.missing.join(", ")}.</EmptyState>
			{:else}
				<div class="flex min-w-0 flex-col gap-2" data-view-component={p.name}>{#each def.body as child, i (i)}<Self node={child} scope={made.scope} {host} depth={depth + 1} />{/each}</div>
			{/if}
		{:else}
			<EmptyState>No component {p.name} here.</EmptyState>
		{/if}
	{:else if node.type === "button"}
		{@render actionButton(p as ViewAction, {}, p.variant ?? "secondary")}
	{:else if node.type === "menu"}
		<details class="relative">
			<summary class="inline-flex h-8 cursor-pointer list-none items-center rounded-(--r-2) border border-line px-2.5 text-(length:--text-sm)/(--lh) hover:bg-(--hover)">{bindText(p.label, scope)} ▾</summary>
			<div class="absolute z-10 mt-1 flex min-w-40 flex-col rounded-(--r-3) border border-line bg-(--panel) p-1 shadow-lg" role="menu">
				{#each p.items as item, i (i)}<button type="button" role="menuitem" class="rounded-(--r-2) px-2 py-1 text-left text-(length:--text-sm)/(--lh) hover:bg-(--hover) disabled:opacity-50" disabled={!actionReady(item, scope)} onclick={() => call(item)}>{bindText(item.label ?? item.action, scope)}</button>{/each}
			</div>
		</details>
	{:else if node.type === "form"}
		<form
			class="flex min-w-0 flex-col gap-2"
			onsubmit={(e) => {
				e.preventDefault();
				const action = asAction(p.submit);
				const values = formValues(e.currentTarget, p.fields);
				const local = { ...scope, $form: values };
				if (actionReady(action, local)) host.onaction(action, formArgs(action, values, scope));
			}}
		>
			{#each p.fields as field (field.name)}
				<label class="flex flex-col gap-1 text-(length:--text-sm)/(--lh)">
					<span class="text-(--text-2)">{field.label}{field.required ? " *" : ""}</span>
					{#if field.input === "textarea"}
						<textarea class="rounded-(--r-2) border border-line bg-bg p-2" name={field.name} required={field.required} placeholder={field.placeholder}>{field.value ?? ""}</textarea>
					{:else if field.input === "select" || field.input === "multiselect"}
						<select class="h-8 rounded-(--r-2) border border-line bg-bg px-2" name={field.name} multiple={field.input === "multiselect"} required={field.required}>
							{#each field.options ?? [] as option (option)}<option value={option} selected={field.value === option || (Array.isArray(field.value) && field.value.includes(option))}>{option}</option>{/each}
						</select>
					{:else if field.input === "toggle"}
						<input type="checkbox" name={field.name} checked={Boolean(field.value)} />
					{:else}
						<input class="h-8 rounded-(--r-2) border border-line bg-bg px-2" name={field.name} type={field.input === "secret" ? "password" : field.input === "date" ? "date" : field.input === "number" ? "number" : "text"} autocomplete={field.input === "secret" ? "off" : undefined} required={field.required} placeholder={field.placeholder} value={field.input === "secret" ? "" : (field.value ?? "")} />
					{/if}
				</label>
			{/each}
			<div><Button size="sm" variant="primary" type="submit" loading={host.busy?.has(p.submit.action)}>{bindText(p.submit.label ?? "Save", scope)}</Button></div>
		</form>
	{:else if node.type === "input" || node.type === "textarea"}
		<label class="flex min-w-0 flex-col gap-1 text-(length:--text-sm)/(--lh)">
			{#if p.label}<span class="text-(--text-2)">{bindText(p.label, scope)}</span>{/if}
			{#if node.type === "textarea"}
				<textarea class="rounded-(--r-2) border border-line bg-bg p-2" value={String(bindData(p.bind, scope) ?? "")} oninput={(e) => host.onbind?.(p.bind, e.currentTarget.value)}></textarea>
			{:else}
				<input class="h-8 rounded-(--r-2) border border-line bg-bg px-2" placeholder={p.placeholder} value={String(bindData(p.bind, scope) ?? "")} oninput={(e) => host.onbind?.(p.bind, e.currentTarget.value)} />
			{/if}
		</label>
	{:else if node.type === "select"}
		<label class="flex items-center gap-2 text-(length:--text-sm)/(--lh)">
			{#if p.label}<span class="text-(--text-2)">{bindText(p.label, scope)}</span>{/if}
			<select class="h-8 rounded-(--r-2) border border-line bg-bg px-2" value={String(bindData(p.bind, scope) ?? "")} onchange={(e) => host.onbind?.(p.bind, e.currentTarget.value)}>
				{#each p.options as option (option)}<option value={option}>{humanize(option)}</option>{/each}
			</select>
		</label>
	{:else if node.type === "toggle"}
		<Toggle label={bindText(p.label, scope)} checked={Boolean(bindData(p.bind, scope))} onchange={(checked: boolean) => host.onbind?.(p.bind, checked)} />
	{:else if node.type === "filter"}
		{@const current = bindData(p.bind, scope)}
		{@const chosen = Array.isArray(current) ? (current as string[]) : current ? [String(current)] : []}
		<div class="flex flex-wrap items-center gap-1" role="group" aria-label={p.label ?? "Filter"}>
			{#each p.options as option (option)}
				<Button size="sm" variant="ghost" pressed={chosen.includes(option)} onclick={() => host.onbind?.(p.bind, chosen.includes(option) ? chosen.filter((o) => o !== option) : [...chosen, option])}>{humanize(option)}</Button>
			{/each}
		</div>
	{:else if node.type === "empty"}
		<EmptyState>
			{bindText(p.text, scope)}
			{#snippet action()}{#if p.action}{@render actionButton(p.action, {}, "secondary")}{/if}{/snippet}
		</EmptyState>
	{:else if node.type === "loading"}
		<p class="text-(length:--text-sm)/(--lh) text-(--text-2)" aria-busy="true">{bindText(p.text ?? "Loading…", scope)}</p>
	{:else if node.type === "error"}
		<Status label={bindText(p.text, scope)} tone="danger" variant="banner" />
	{/if}
{/if}
