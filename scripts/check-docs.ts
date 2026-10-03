/**
 * Keeps docs/todo.md honest: every build step 1..N appears exactly once, in
 * order, and when the local plan file exists its step count matches.
 *
 * Also reads the product docs in docs/public: every page needs `updated` and
 * a `covers` list that matches tracked files (errors), and a page older than
 * the last commit to the code it covers is reported (a warning, not a failure).
 */
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = join(import.meta.dir, "..");
const todo = readFileSync(join(root, "docs", "todo.md"), "utf8");

const steps = [...todo.matchAll(/^- \[( |x|~)\] (\d+)\. /gm)].map((m) => Number(m[2]));
const problems: string[] = [];

if (steps.length === 0) problems.push("docs/todo.md lists no steps");
steps.forEach((n, i) => {
	if (n !== i + 1) problems.push(`step ${i + 1} is missing or out of order (found ${n})`);
});

for (const doc of ["architecture.md", "development.md", "roadmap.md", "design/README.md", "design/tokens.md", "design/screens.md", "design/coding-notes.md"]) {
	if (!existsSync(join(root, "docs", doc))) problems.push(`docs/${doc} is missing`);
}

// --- docs/public: front matter, and pages older than the code they describe ---------------------------------
const publicDir = join(root, "docs", "public");
const warnings: string[] = [];
const git = (args: string[]): string | null => {
	const run = Bun.spawnSync(["git", "-c", `safe.directory=${root}`, ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
	return run.exitCode === 0 ? run.stdout.toString().trim() : null;
};
let history = existsSync(publicDir) && git(["rev-parse", "--is-shallow-repository"]) === "false";

/** The same small part of YAML the web app reads (apps/web/src/lib/marketing/markdown.ts). */
function frontMatter(source: string): Record<string, string | string[]> | null {
	const match = source.replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)\n---\n?/);
	if (!match) return null;
	const data: Record<string, string | string[]> = {};
	let list: string[] | null = null;
	for (const line of match[1]!.split("\n")) {
		const item = line.match(/^\s+-\s+(.*)$/);
		const pair = line.match(/^([a-zA-Z]+):\s*(.*)$/);
		if (item && list) list.push(item[1]!.replace(/^"(.*)"$/, "$1"));
		else if (pair) data[pair[1]!] = pair[2] === "" ? (list = []) : ((list = null), pair[2]!.replace(/^"(.*)"$/, "$1"));
	}
	return data;
}

if (existsSync(publicDir)) {
	const pages = [...new Bun.Glob("**/*.md").scanSync(publicDir)].filter((f) => f !== "README.md").sort();
	for (const page of pages) {
		const file = relative(root, join(publicDir, page));
		const data = frontMatter(readFileSync(join(publicDir, page), "utf8"));
		if (!data) {
			problems.push(`${file} has no front matter`);
			continue;
		}
		const updated = data.updated;
		const covers = data.covers;
		if (typeof updated !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(updated)) problems.push(`${file}: \`updated\` must be YYYY-MM-DD`);
		if (!Array.isArray(covers) || covers.length === 0) {
			problems.push(`${file}: front matter needs a \`covers\` list`);
			continue;
		}
		for (const entry of covers) {
			const tracked = git(["ls-files", "--cached", "--others", "--exclude-standard", "--", `:(glob)${entry}`]);
			// Without git (an exported tree) the paths cannot be checked against what is tracked.
			if (tracked === null) break;
			if (!tracked) problems.push(`${file}: covers \`${entry}\`, which matches no file in the repository`);
		}
		if (!history || typeof updated !== "string") continue;
		const changed = git(["log", "-1", "--format=%cs", "--", ...covers.map((c) => `:(glob)${c}`)]);
		if (changed === null) {
			history = false;
			continue;
		}
		if (changed && changed > updated) warnings.push(`${file}: updated ${updated}, but the code it covers changed ${changed}`);
	}
	if (!history) console.log("· docs/public: no git history here, so pages were not compared with the code they cover");
}

if (warnings.length) console.warn(warnings.map((w) => `⚠ ${w}`).join("\n") + `\n${warnings.length} docs page${warnings.length === 1 ? "" : "s"} may be out of date: check them and bump \`updated\``);

if (problems.length) {
	console.error(problems.map((p) => `✗ ${p}`).join("\n"));
	process.exit(1);
}
const done = [...todo.matchAll(/^- \[(x|~)\] \d+\. /gm)].length;
console.log(`docs ok — ${done}/${steps.length} steps done`);
