// three.js prepends a prelude (version, precision, defines, built-in
// uniforms) to a ShaderMaterial's source before it compiles, so the
// compiler's line numbers count from the top of that prelude. These helpers
// find where the user's source starts in the final source and rewrite the
// log's line numbers to the user's own lines.

const lines = (s: string) => s.replace(/\r\n?/g, "\n").split("\n");

/**
 * How many lines of `final` come before the user's source, or null when the
 * user's source cannot be found in it. three.js appends the user's source at
 * the end, so the tail match is tried first; a search for the user's first
 * line is the fallback for sources three.js rewrote (includes, unrolled loops).
 */
export function preludeLines(final: string, user: string): number | null {
	const f = lines(final);
	const u = lines(user);
	while (u.length && !u[u.length - 1]!.trim()) u.pop();
	while (f.length && !f[f.length - 1]!.trim()) f.pop();
	if (!u.length) return null;
	const start = f.length - u.length;
	if (start >= 0 && u.every((l, i) => f[start + i]!.trim() === l.trim())) return start;
	const first = u.findIndex((l) => l.trim());
	if (first < 0) return null;
	const want = u[first]!.trim();
	const at = f.findIndex((l, i) => l.trim() === want && u.slice(first, first + 3).every((n, j) => (f[i + j] ?? "").trim() === n.trim()));
	return at < 0 ? null : at - first;
}

// "ERROR: 0:45: 'foo' : undeclared identifier" (ANGLE, Mesa, Apple) and
// "0(45) : error C1008: ..." (NVIDIA).
const LINE_REFS = /\b(\d+):(\d+)(?=:)|\b(\d+)\((\d+)\)/g;

/**
 * Rewrite the line numbers in one info log from the final source to the
 * user's source. A line inside the prelude reads "prelude line N". Each log
 * line that names a user line gets that source line appended, so the panel
 * shows what is wrong without counting.
 */
export function mapShaderLog(log: string, final: string | null, user: string, label?: string): string {
	const offset = final == null ? null : preludeLines(final, user);
	const src = lines(user);
	const out = lines(log.trim()).map((row) => {
		if (offset == null) return row;
		let hit: number | null = null;
		const mapped = row.replace(LINE_REFS, (m, a, b, c, d) => {
			const file = a ?? c;
			const n = Number(b ?? d);
			const userLine = n - offset;
			if (userLine < 1) return c != null ? `${file}(prelude line ${n})` : `${file}:prelude line ${n}`;
			if (userLine > src.length) return m;
			hit ??= userLine;
			return c != null ? `${file}(${userLine})` : `${file}:${userLine}`;
		});
		if (hit == null) return mapped;
		const text = src[hit - 1]!.trim();
		return text ? `${mapped}\n    ${hit} | ${text}` : mapped;
	});
	const body = out.join("\n");
	return label ? `${label}:\n${body}` : body;
}
