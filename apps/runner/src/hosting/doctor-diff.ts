/** A small unified diff of two texts (whole-file, 3 lines of context). Pure; the doctor shows it, nothing applies it. */
export function unifiedDiff(path: string, before: string | null, after: string): string {
	const a = before === null ? [] : before.replace(/\n$/, "").split("\n");
	const b = after.replace(/\n$/, "").split("\n");
	// Longest common subsequence table.
	const n = a.length;
	const m = b.length;
	const t: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
	for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i]![j] = a[i] === b[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
	const ops: { op: " " | "-" | "+"; line: string }[] = [];
	let i = 0;
	let j = 0;
	while (i < n && j < m) {
		if (a[i] === b[j]) ops.push({ op: " ", line: a[i++]! }), j++;
		else if (t[i + 1]![j]! >= t[i]![j + 1]!) ops.push({ op: "-", line: a[i++]! });
		else ops.push({ op: "+", line: b[j++]! });
	}
	while (i < n) ops.push({ op: "-", line: a[i++]! });
	while (j < m) ops.push({ op: "+", line: b[j++]! });
	if (!ops.some((o) => o.op !== " ")) return "";
	const out = [`--- ${before === null ? "/dev/null" : path}`, `+++ ${path}`];
	const keep = ops.map((o, k) => o.op !== " " || ops.slice(Math.max(0, k - 3), k + 4).some((x) => x.op !== " "));
	let skipped = false;
	for (let k = 0; k < ops.length; k++) {
		if (!keep[k]) {
			skipped = true;
			continue;
		}
		if (skipped) out.push("@@ … @@");
		skipped = false;
		out.push(`${ops[k]!.op}${ops[k]!.line}`);
	}
	return `${out.join("\n")}\n`;
}
