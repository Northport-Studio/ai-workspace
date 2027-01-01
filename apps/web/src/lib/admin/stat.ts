/** A KPI tile's change line (Pane `.p-stat-delta`) and spark line (`.p-spark`), worked out from the numbers. */

export interface StatDelta {
	/** "12%", "3 pts", "4", "New". */
	text: string;
	dir: "up" | "down" | "flat" | "new";
	/** The `.p-stat-delta` tone: good news, bad news, or none. */
	tone: "good" | "bad" | "";
	/** Read out: "up 12% on the period before". */
	said: string;
}

export function statDelta(current: number, previous: number, opts: { kind?: "percent" | "points" | "count"; good?: "up" | "down" | "neither" } = {}): StatDelta {
	const kind = opts.kind ?? "percent";
	const good = opts.good ?? "up";
	const diff = current - previous;
	if (kind === "percent" && previous === 0 && current > 0) return { text: "New", dir: "new", tone: "", said: "new this period" };
	let text: string;
	if (kind === "points") text = `${Math.abs(diff * 100).toFixed(Math.abs(diff) < 0.1 ? 1 : 0)} pts`;
	else if (kind === "count") text = Math.abs(diff).toLocaleString("en-US");
	else if (previous === 0) text = "0%";
	else {
		const pct = Math.abs(diff / previous) * 100;
		text = `${pct < 10 && pct > 0 && pct % 1 ? pct.toFixed(1) : Math.round(pct)}%`;
	}
	if (Math.abs(diff) < 1e-12) return { text, dir: "flat", tone: "", said: "no change on the period before" };
	const dir = diff > 0 ? "up" : "down";
	const tone = good === "neither" ? "" : (dir === "up") === (good === "up") ? "good" : "bad";
	return { text, dir, tone, said: `${dir} ${text} on the period before` };
}

/** The points of a spark line in a `w`×`h` box (the last point is the "now" dot). Empty under two points. */
export function sparkPath(points: readonly number[], w = 96, h = 36): { d: string; last: { x: number; y: number } } | null {
	if (points.length < 2) return null;
	const max = Math.max(...points);
	const min = Math.min(...points);
	const span = max - min || 1;
	const xy = points.map((p, i) => ({ x: (i / (points.length - 1)) * w, y: h - 2 - ((p - min) / span) * (h - 4) }));
	return { d: xy.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" "), last: xy[xy.length - 1]! };
}
