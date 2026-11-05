/** A count as a tab shows it, short: 980, 1.2k, 34k, 1.5M. */
export function shortCount(n: number): string {
	const abs = Math.abs(n);
	if (abs < 1000) return String(n);
	const short = (value: number) => (Math.abs(value) < 10 ? value.toFixed(1).replace(/\.0$/, "") : String(Math.round(value)));
	const thousands = short(n / 1000);
	// 999,999 rounds to 1000k: that is 1M.
	if (abs < 1_000_000 && Math.abs(Number(thousands)) < 1000) return `${thousands}k`;
	return `${short(n / 1_000_000)}M`;
}
