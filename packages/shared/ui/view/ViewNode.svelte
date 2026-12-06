<script lang="ts">
	/**
	 * One element of a view, and what is inside it. Reads its data from `scope` through the view bindings and gives
	 * every click to `host`; it holds no state beyond which tab is open and whether a section is folded.
	 */
	import { actionReady, asAction, bindArgs, bindData, bindText, chartData, fieldOf, formatValue, FRAME_SANDBOX, frameDocument, readFrameMessage, run, titleOf, toneOf, type ViewAction, type ViewNode } from "../../src/view/index.ts";
	import Avatar from "../Avatar.svelte";
	import Button from "../Button.svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import Toggle from "../Toggle.svelte";
	import EmptyState from "../controls/EmptyState.svelte";
	import Kbd from "../controls/Kbd.svelte";
	import { cx } from "../cx.ts";
	import BarChart from "../monitors/BarChart.svelte";
	import LineChart from "../monitors/LineChart.svelte";
	import Meter from "../settings/Meter.svelte";
	import Sparkline from "../settings/Sparkline.svelte";
	import StatTile from "../settings/StatTile.svelte";
	import Self from "./ViewNode.svelte";
	import type { Scope, ViewHost } from "./host.ts";

	interface Props {
		node: ViewNode;
		scope: Scope;
		host: ViewHost;
	}

	let { node, scope, host }: Props = $props();

	const p = $derived(node as Record<string, any>);
	const shown = $derived(!node.when || Boolean(run(node.when, scope)));
	const GAP: Record<string, string> = { none: "gap-0", xs: "gap-1", sm: "gap-2", md: "gap-3", lg: "gap-5" };
	const TEXT: Record<string, string> = { display: "text-display font-semibold", title: "text-h2 font-semibold", heading: "text-h3 font-medium", body: "text-body", small: "text-small", mono: "font-mono text-small", muted: "text-small text-fg-muted" };
	const TONE: Record<string, string> = { default: "text-fg", muted: "text-fg-muted", info: "text-info-text", success: "text-ok-text", warning: "text-warn-text", danger: "text-danger-text", accent: "text-accent-text" };
	const WEIGHT: Record<string, string> = { regular: "font-normal", medium: "font-medium", semibold: "font-semibold", bold: "font-bold" };
	const FONT: Record<string, string> = { system: "font-sans", product: "font-sans", mono: "font-mono", serif: "font-serif" };
	type Tone = "neutral" | "info" | "ok" | "warn" | "danger";
	const STATUS_TONE: Record<string, Tone> = { neutral: "neutral", info: "info", success: "ok", ok: "ok", warning: "warn", warn: "warn", danger: "danger" };

	let tab = $state(0);
	let folded = $state(false);
	let form = $state<Record<string, unknown>>({});
	let frameHeight = $state<number | null>(null);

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
		if (value && typeof value === "object") return String((value as { text?: unknown; label?: unknown; state?: unknown; on?: unknown }).text ?? (value as { label?: unknown }).label ?? (value as { state?: unknown }).state ?? (value as { on?: unknown }).on ?? "");
		return value === undefined || value === null ? "" : String(value);
	};
	const statusOf = (value: unknown): { label: string; tone: Tone } => {
		const v = value as { state?: string; label?: string; tone?: string } | string | null | undefined;
		if (v && typeof v === "object") return { label: v.label ?? humanize(v.state ?? ""), tone: STATUS_TONE[v.tone ?? ""] ?? toneOf(v.state) };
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
	const scopeWithSelection = (source: string) => ({ ...scope, $selection: rowsOf(source).filter((row, i) => selectedIn(source).includes(rowId(row, i))) });

	function frameMessages(el: HTMLIFrameElement, payload: unknown) {
		let data = payload;
		const send = () => el.contentWindow?.postMessage({ yard: 1, type: "data", payload: data }, "*");
		const listen = (e: MessageEvent) => {
			if (e.source !== el.contentWindow) return;
			const msg = readFrameMessage(e.data);
			if (msg?.type === "resize") frameHeight = msg.height;
			else if (msg?.type === "call") call({ action: msg.action, with: msg.with });
		};
		addEventListener("message", listen);
		el.addEventListener("load", send);
		return {
			update(next: unknown) {
				data = next;
				send();
			},
			destroy: () => removeEventListener("message", listen),
		};
	}
</script>

{#snippet kids(list: ViewNode[] | undefined, at: Scope = scope)}
	{#each list ?? [] as child, i (i)}<Self node={child} scope={at} {host} />{/each}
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
	{:else if node.type === "grid"}
		<div class={cx("grid min-w-0", GAP[p.gap ?? "md"])} style={`grid-template-columns: repeat(auto-fit, minmax(min(100%, ${p.min ?? (p.columns ? `max(${Math.floor(100 / p.columns) - 4}%, 8rem)` : "14rem")}), 1fr))`}>{@render kids(node.children)}</div>
	{:else if node.type === "card"}
		<div class="flex min-w-0 flex-col gap-2 rounded-panel border border-line bg-surface p-3">
			{#if p.title}<div class="flex flex-col"><span class="text-body font-medium">{bindText(p.title, scope)}</span>{#if p.subtitle}<span class="text-small text-fg-muted">{bindText(p.subtitle, scope)}</span>{/if}</div>{/if}
			{@render kids(node.children)}
		</div>
	{:else if node.type === "section"}
		<section class="flex min-w-0 flex-col gap-2">
			{#if p.title}
				{#if p.collapsible}
					<button type="button" class="flex items-center gap-1 text-left text-small font-medium text-fg-muted hover:text-fg" aria-expanded={!folded} onclick={() => (folded = !folded)}>{folded ? "▸" : "▾"} {bindText(p.title, scope)}</button>
				{:else}<h3 class="text-small font-medium text-fg-muted">{bindText(p.title, scope)}</h3>{/if}
			{/if}
			{#if !folded}{@render kids(node.children)}{/if}
		</section>
	{:else if node.type === "split"}
		<div class="grid min-w-0 gap-3 md:grid-cols-2">{@render kids(node.children)}</div>
	{:else if node.type === "tabs"}
		<div class="flex min-w-0 flex-col gap-2">
			<div class="flex gap-1 overflow-x-auto border-b border-line" role="tablist">
				{#each p.tabs as t, i (i)}<button type="button" role="tab" aria-selected={tab === i} class={cx("-mb-px whitespace-nowrap border-b-2 px-2 py-1 text-small", tab === i ? "border-accent text-fg" : "border-transparent text-fg-muted hover:text-fg")} onclick={() => (tab = i)}>{bindText(t.label, scope)}</button>{/each}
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
		{#if host.markdown}<div class="prose-view min-w-0 text-body">{@html host.markdown(bindText(p.text, scope))}</div>{:else}<p class="whitespace-pre-wrap text-body">{bindText(p.text, scope)}</p>{/if}
	{:else if node.type === "code"}
		<pre class="overflow-x-auto rounded-control border border-line bg-bg-subtle p-2 font-mono text-small"><code>{bindText(p.text, scope)}</code></pre>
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
			{#snippet tableCell(row: unknown, col: { field: string; as?: string; link?: string })}
				{#if col.as === "status"}
					{@const st = statusOf(fieldOf(row, col.field))}
					{#if st.label}<Status label={st.label} tone={st.tone} variant="plain" />{/if}
				{:else if col.as === "person"}
					{@const name = cell(row, col.field, "text")}
					{#if name}<span class="inline-flex items-center gap-1.5"><Avatar {name} size={18} />{name}</span>{/if}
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
						<li class={cx("flex flex-col gap-1.5 rounded-panel border border-line p-3", selectedIn(p.rows).includes(id) ? "bg-accent-subtle" : "bg-surface")}>
							<div class="flex min-h-11 items-center gap-2">
								{#if mode !== "none"}<input class="size-5 flex-none" type={mode === "one" ? "radio" : "checkbox"} aria-label={`Select ${titleOf(row)}`} checked={selectedIn(p.rows).includes(id)} onchange={() => toggleRow(p.rows, id, mode)} />{/if}
								<span class="min-w-0 flex-1 text-body font-medium">{#if head}{@render tableCell(row, head)}{/if}</span>
							</div>
							{#if rest.length}
								<dl class="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-small">
									{#each rest as col (col.field)}
										<dt class="text-fg-muted">{col.label ?? humanize(col.field.split(".").at(-1) ?? col.field)}</dt>
										<dd class="m-0 min-w-0 break-words">{@render tableCell(row, col)}</dd>
									{/each}
								</dl>
							{/if}
							{#if p.rowActions?.length}<div class="flex flex-wrap gap-1">{#each p.rowActions as ra, j (j)}{@render actionButton(ra, { $row: row, $selection: [row] }, "ghost")}{/each}</div>{/if}
						</li>
					{/each}
				</ul>
			{/if}
			<div class={cx("min-w-0 overflow-x-auto rounded-panel border border-line", cards && "@max-[480px]:hidden")}>
				<table class="w-full text-small">
					<thead class="bg-bg-subtle text-left text-fg-muted">
						<tr>
							{#if mode !== "none"}<th class="w-8 px-2 py-1.5"><span class="sr-only">Select</span></th>{/if}
							{#each p.columns as col (col.field)}<th class={cx("px-2 py-1.5 font-medium", col.align === "end" ? "text-right" : "")} style={col.width ? `width:${col.width}` : undefined}>{col.label ?? humanize(col.field.split(".")[col.field.split(".").length > 1 && /^[A-Z]/.test(col.field) ? 0 : col.field.split(".").length - 1] ?? col.field)}</th>{/each}
							{#if p.rowActions?.length}<th class="px-2 py-1.5"><span class="sr-only">Actions</span></th>{/if}
						</tr>
					</thead>
					<tbody>
						{#each rows as row, i (rowId(row, i))}
							{@const id = rowId(row, i)}
							<tr class={cx("border-t border-line", selectedIn(p.rows).includes(id) ? "bg-accent-subtle" : "hover:bg-surface-hover")}>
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
			{#if mode === "multi" && selectedIn(p.rows).length}<p class="text-small text-fg-muted" data-view-selection>{selectedIn(p.rows).length} selected</p>{/if}
		{/if}
	{:else if node.type === "list"}
		{@const rows = rowsOf(p.rows)}
		{#if !rows.length}
			<EmptyState>{bindText(p.empty ?? "Nothing here yet", scope)}</EmptyState>
		{:else}
			<ul class="flex min-w-0 flex-col">
				{#each rows as row, i (rowId(row, i))}
					{@const st = p.status ? statusOf(fieldOf(row, p.status)) : null}
					<li class="flex min-w-0 items-center gap-2 rounded-control px-1.5 py-1 hover:bg-surface-hover">
						{#if st?.label}<Status label={st.label} tone={st.tone} variant="icon" />{/if}
						<button type="button" class="flex min-w-0 flex-1 flex-col text-left" onclick={() => host.onopen?.(row)}>
							<span class="truncate text-small">{p.title ? cell(row, p.title, "text") : titleOf(row)}</span>
							{#if p.subtitle}<span class="truncate text-small text-fg-muted">{cell(row, p.subtitle, "text")}</span>{/if}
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
				<div class="flex w-56 flex-none flex-col gap-1.5 rounded-panel bg-bg-subtle p-2">
					<span class="text-small font-medium text-fg-muted">{humanize(column)} · {inColumn.length}</span>
					{#each inColumn as row, i (rowId(row, i))}<button type="button" class="rounded-control border border-line bg-surface p-2 text-left text-small hover:bg-surface-hover" onclick={() => host.onopen?.(row)}>{p.title ? cell(row, p.title, "text") : titleOf(row)}</button>{/each}
				</div>
			{/each}
		</div>
	{:else if node.type === "keyvalue"}
		<dl class="grid min-w-0 grid-cols-[minmax(6rem,auto)_1fr] gap-x-4 gap-y-1 text-small">
			{#each p.items as item (item.label)}
				{@const value = bindData(item.value, scope)}
				<dt class="text-fg-muted">{item.label}</dt>
				<dd class="min-w-0 break-words">{item.as && item.as !== "text" ? formatValue(value, item.as) : (value ?? bindText(item.value, scope))}</dd>
			{/each}
		</dl>
	{:else if node.type === "tree"}
		{#snippet branch(rows: unknown[], depth: number)}
			<ul class={cx("flex flex-col", depth ? "ml-4 border-l border-line pl-2" : "")}>
				{#each rows as row, i (rowId(row, i))}
					<li class="flex flex-col"><button type="button" class="rounded-control px-1 py-0.5 text-left text-small hover:bg-surface-hover" onclick={() => host.onopen?.(row)}>{cell(row, p.title, "text")}</button>{#if p.children && depth < 8}{@render branch(rowsOf(fieldOf(row, p.children)), depth + 1)}{/if}</li>
				{/each}
			</ul>
		{/snippet}
		{@render branch(rowsOf(p.rows), 0)}
	{:else if node.type === "timeline"}
		<ol class="flex min-w-0 flex-col gap-2 border-l border-line pl-3">
			{#each rowsOf(p.rows) as row, i (rowId(row, i))}
				<li class="flex flex-col"><span class="text-small text-fg-muted">{formatValue(fieldOf(row, p.at), "datetime")}</span><span class="text-small">{cell(row, p.title, "text")}</span></li>
			{/each}
		</ol>
	{:else if node.type === "chart"}
		{@const fmt = (v: number) => formatValue(v, p.format ?? "number")}
		{@const title = p.title ? bindText(p.title, scope) : ""}
		<figure class="flex min-w-0 flex-col gap-1">
			{#if title && p.chart !== "number"}<figcaption class="text-small font-medium">{title}</figcaption>{/if}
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
							<div class="flex items-center gap-2 text-small"><span class="w-24 truncate">{lbl}</span><Meter label={lbl} value={values[i]! / total} text={`${fmt(values[i]!)} · ${Math.round((values[i]! / total) * 100)}%`} /></div>
						{/each}
					</div>
				{:else if p.chart === "table"}
					<table class="w-full text-small"><tbody>{#each data.labels as lbl, i (i)}<tr class="border-t border-line"><td class="py-1">{lbl}</td>{#each data.series as s (s.name)}<td class="py-1 text-right tabular-nums">{s.values[i] === null ? "" : fmt(s.values[i]!)}</td>{/each}</tr>{/each}</tbody></table>
				{:else}
					<LineChart labels={data.labels} series={data.series} label={title || "Chart"} format={fmt} height={p.height} />
				{/if}
			{/if}
			{#if p.snapshotAt}<span class="text-small text-fg-muted">As of {formatValue(p.snapshotAt, "datetime")}</span>{/if}
		</figure>
	{:else if node.type === "status"}
		{@const st = statusOf(bindData(p.value, scope) ?? p.value)}
		<Status label={p.label ? bindText(p.label, scope) : st.label} tone={p.tone ? (STATUS_TONE[bindText(p.tone, scope)] ?? st.tone) : st.tone} variant="chip" />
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
		<span class="inline-flex items-center gap-1.5 text-small"><Avatar {name} size={18} />{name}</span>
	{:else if node.type === "date"}
		{@const value = bindData(p.value, scope) ?? p.value}
		<time class="text-small text-fg-muted" datetime={String(value)} title={formatValue(value, "datetime")}>{formatValue(value, p.as ?? "date")}</time>
	{:else if node.type === "image"}
		<img class="max-w-full rounded-control border border-line object-contain" src={bindText(p.src, scope)} alt={p.alt ?? ""} style={p.height ? `max-height:${p.height}px` : undefined} loading="lazy" />
	{:else if node.type === "file" || node.type === "embed"}
		{@const ref = bindData(p.ref, scope) ?? p.ref}
		<button type="button" class="flex min-w-0 items-center gap-2 rounded-panel border border-line bg-surface p-2 text-left text-small hover:bg-surface-hover" onclick={() => host.onopen?.(ref)}>{p.label ? bindText(p.label, scope) : titleOf(ref) || String(ref)}</button>
	{:else if node.type === "frame"}
		{@const script = host.frameScript?.(bindText(p.src, scope))}
		{#if script}
			<div class="flex min-w-0 flex-col gap-1">
				<iframe class="w-full rounded-panel border border-line" title={p.title ?? "Custom element"} sandbox={FRAME_SANDBOX} referrerpolicy="no-referrer" srcdoc={frameDocument({ scriptUrl: script.url, assetOrigin: script.origin, theme: host.theme ?? "light" })} style={`height:${frameHeight ?? p.height ?? 240}px`} use:frameMessages={scope}></iframe>
				<span class="text-small text-fg-muted">Drawn by the mod</span>
			</div>
		{:else}
			<EmptyState>This element's file is not in the mod.</EmptyState>
		{/if}
	{:else if node.type === "button"}
		{@render actionButton(p as ViewAction, {}, p.variant ?? "secondary")}
	{:else if node.type === "menu"}
		<details class="relative">
			<summary class="inline-flex h-8 cursor-pointer list-none items-center rounded-control border border-line px-2.5 text-small hover:bg-surface-hover">{bindText(p.label, scope)} ▾</summary>
			<div class="absolute z-10 mt-1 flex min-w-40 flex-col rounded-panel border border-line bg-surface p-1 shadow-lg" role="menu">
				{#each p.items as item, i (i)}<button type="button" role="menuitem" class="rounded-control px-2 py-1 text-left text-small hover:bg-surface-hover disabled:opacity-50" disabled={!actionReady(item, scope)} onclick={() => call(item)}>{bindText(item.label ?? item.action, scope)}</button>{/each}
			</div>
		</details>
	{:else if node.type === "form"}
		<form
			class="flex min-w-0 flex-col gap-2"
			onsubmit={(e) => {
				e.preventDefault();
				call(p.submit, { $form: { ...Object.fromEntries(p.fields.map((f: { name: string; value?: unknown }) => [f.name, f.value ?? ""])), ...form } });
			}}
		>
			{#each p.fields as field (field.name)}
				<label class="flex flex-col gap-1 text-small">
					<span class="text-fg-muted">{field.label}{field.required ? " *" : ""}</span>
					{#if field.input === "textarea"}
						<textarea class="rounded-control border border-line bg-bg p-2" required={field.required} placeholder={field.placeholder} oninput={(e) => (form[field.name] = e.currentTarget.value)}>{field.value ?? ""}</textarea>
					{:else if field.input === "select" || field.input === "multiselect"}
						<select class="h-8 rounded-control border border-line bg-bg px-2" multiple={field.input === "multiselect"} required={field.required} onchange={(e) => (form[field.name] = field.input === "multiselect" ? [...e.currentTarget.selectedOptions].map((o) => o.value) : e.currentTarget.value)}>
							{#each field.options ?? [] as option (option)}<option value={option} selected={field.value === option}>{option}</option>{/each}
						</select>
					{:else if field.input === "toggle"}
						<input type="checkbox" checked={Boolean(field.value)} onchange={(e) => (form[field.name] = e.currentTarget.checked)} />
					{:else}
						<input class="h-8 rounded-control border border-line bg-bg px-2" type={field.input === "secret" ? "password" : field.input === "date" ? "date" : field.input === "number" ? "number" : "text"} autocomplete={field.input === "secret" ? "off" : undefined} required={field.required} placeholder={field.placeholder} value={field.input === "secret" ? "" : (field.value ?? "")} oninput={(e) => (form[field.name] = e.currentTarget.value)} />
					{/if}
				</label>
			{/each}
			<div><Button size="sm" variant="primary" type="submit" loading={host.busy?.has(p.submit.action)}>{bindText(p.submit.label ?? "Save", scope)}</Button></div>
		</form>
	{:else if node.type === "input" || node.type === "textarea"}
		<label class="flex min-w-0 flex-col gap-1 text-small">
			{#if p.label}<span class="text-fg-muted">{bindText(p.label, scope)}</span>{/if}
			{#if node.type === "textarea"}
				<textarea class="rounded-control border border-line bg-bg p-2" value={String(bindData(p.bind, scope) ?? "")} oninput={(e) => host.onbind?.(p.bind, e.currentTarget.value)}></textarea>
			{:else}
				<input class="h-8 rounded-control border border-line bg-bg px-2" placeholder={p.placeholder} value={String(bindData(p.bind, scope) ?? "")} oninput={(e) => host.onbind?.(p.bind, e.currentTarget.value)} />
			{/if}
		</label>
	{:else if node.type === "select"}
		<label class="flex items-center gap-2 text-small">
			{#if p.label}<span class="text-fg-muted">{bindText(p.label, scope)}</span>{/if}
			<select class="h-8 rounded-control border border-line bg-bg px-2" value={String(bindData(p.bind, scope) ?? "")} onchange={(e) => host.onbind?.(p.bind, e.currentTarget.value)}>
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
		<p class="text-small text-fg-muted" aria-busy="true">{bindText(p.text ?? "Loading…", scope)}</p>
	{:else if node.type === "error"}
		<Status label={bindText(p.text, scope)} tone="danger" variant="banner" />
	{/if}
{/if}
