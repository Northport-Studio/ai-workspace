<script lang="ts">
	interface Props {
		/** This period. */
		current: number;
		/** The period it is read against. */
		previous: number;
		/** `percent`: the change as a share of before; `points`: rates (0 to 1), the change in percentage points; `count`: the difference. */
		kind?: "percent" | "points" | "count";
		/** Which way is good news: up (turns, people), down (cost per turn, failures), or neither (cost). */
		good?: "up" | "down" | "neither";
	}

	let { current, previous, kind = "percent", good = "up" }: Props = $props();

	const diff = $derived(current - previous);
	/** Nothing before and something now: new, not an infinite rise. */
	const fresh = $derived(kind === "percent" && previous === 0 && current > 0);
	const text = $derived.by(() => {
		if (fresh) return "New";
		if (kind === "points") return `${Math.abs(diff * 100).toFixed(Math.abs(diff) < 0.1 ? 1 : 0)} pts`;
		if (kind === "count") return Math.abs(diff).toLocaleString("en-US");
		if (previous === 0) return "0%";
		const pct = Math.abs(diff / previous) * 100;
		return `${pct < 10 && pct > 0 && pct % 1 ? pct.toFixed(1) : Math.round(pct)}%`;
	});
	const arrow = $derived(fresh || Math.abs(diff) < 1e-12 ? "" : diff > 0 ? "▲" : "▼");
	const tone = $derived(fresh ? "info" : !arrow || good === "neither" ? "neutral" : (diff > 0) === (good === "up") ? "ok" : "danger");
	const TONES = { ok: "bg-ok-bg text-ok-text", danger: "bg-danger-bg text-danger-text", info: "bg-info-bg text-info-text", neutral: "bg-bg-subtle text-(--text-2)" };
	const said = $derived(fresh ? "new this period" : arrow ? `${diff > 0 ? "up" : "down"} ${text} on the period before` : "no change on the period before");
</script>

<span class="inline-flex flex-none items-center gap-0.5 whitespace-nowrap rounded-(--r-2) px-1.5 text-(length:--text-sm)/(--lh) font-medium tabular-nums {TONES[tone]}" data-delta={tone} aria-label={said} title={said}>{arrow ? `${arrow} ` : ""}{text}</span>
