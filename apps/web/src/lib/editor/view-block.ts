/**
 * What a view block in a doc (`@yard/shared/doc` `view-block.ts`) draws for a stored entity: a chart's `Chart`
 * component as a view of one chart element over its rows, anything else as a card of its name and kind.
 */
import { normalizeView, type ViewDef } from "@yard/shared/view";

interface EntityLike {
	id: string;
	kind: string;
	components: Record<string, { data?: unknown }>;
}

/** The Chart component's kinds that the view's chart element names differently. */
const CHART_AS: Record<string, string> = { stat: "number" };

export interface EntityBlock {
	/** A view of the chart, or null for an entity that is not one. */
	view: ViewDef | null;
	scope: Record<string, unknown>;
	label: string;
	/** When it was frozen (a snapshot), else null. */
	snapshotAt: string | null;
}

const labelOf = (entity: EntityLike): string => {
	for (const type of ["Title", "Name", "Chart"]) {
		const data = entity.components[type]?.data as { title?: unknown; text?: unknown; name?: unknown } | undefined;
		const text = data?.title ?? data?.text ?? data?.name;
		if (typeof text === "string" && text.trim()) return text.trim();
	}
	return entity.id;
};

export function entityBlock(entity: EntityLike): EntityBlock {
	const label = labelOf(entity);
	const chart = entity.components.Chart?.data as { chart?: string; x?: string; y?: string[]; title?: string; rows?: Record<string, unknown>[]; snapshotAt?: string } | undefined;
	if (!chart?.chart) return { view: null, scope: {}, label, snapshotAt: null };
	const kind = CHART_AS[chart.chart] ?? chart.chart;
	const rows = Array.isArray(chart.rows) ? chart.rows : [];
	const y = chart.y?.length ? chart.y : undefined;
	const node: Record<string, unknown> =
		kind === "number"
			? { chart: "number", value: y?.[0] && rows.length ? `rows[${rows.length - 1}].${y[0]}` : "0", title: label }
			: { chart: kind, rows: "rows", title: label, ...(chart.x ? { x: chart.x } : {}), ...(y ? { y } : {}) };
	try {
		const view = normalizeView({ id: `entity/${entity.id}`, title: label, slot: "doc.block", body: [{ chart: node }] });
		return { view, scope: { rows }, label, snapshotAt: chart.snapshotAt ?? null };
	} catch {
		return { view: null, scope: {}, label, snapshotAt: chart.snapshotAt ?? null };
	}
}
