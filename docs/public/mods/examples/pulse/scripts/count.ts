// Reads { notes } as JSON on stdin and prints what it counted as JSON: the step's result.
const { notes } = (await Bun.stdin.json()) as { notes: string };
const lines = String(notes ?? "")
	.split("\n")
	.map((line) => line.trim())
	.filter(Boolean);
const perLine = lines.map((line) => line.split(/\s+/).length);
const words = perLine.reduce((sum, n) => sum + n, 0);
console.log(JSON.stringify({ lines: lines.length, words, perLine, runtime: `bun ${Bun.version}` }));
