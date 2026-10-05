#!/usr/bin/env bun
// @ts-nocheck — runs inside the box image, not in any workspace tsconfig; the runner embeds it as a file.
/**
 * `yard` inside a Yard box: this workspace (and, in a project's box, this
 * project) for the person whose terminal or agent turn it runs in.
 *
 *   yard whoami
 *   yard repo list
 *   yard project list
 *   yard worktree list [--project <name>]
 *   yard worktree add <repo> [--readonly] [--project <name>]
 *
 * It holds no API key and makes no network call. It leaves a request in
 * `$YARD_RUN_DIR/cli/`, the runner relays it to Yard over its own link
 * (`apps/runner/src/box/cli-relay.ts`), and Yard answers for the person and
 * workspace `$YARD_BOX_SESSION` names, and nothing else. `--json` prints the
 * answer as one line of JSON.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

const USAGE = `yard — this Yard workspace, from inside its box

  yard whoami                                    who this shell or agent acts as, and where
  yard repo list                                 repositories mounted in the workspace
  yard project list                              open projects
  yard worktree list [--project <name>]          checkouts of a project
  yard worktree add <repo> [--readonly] [--project <name>]
                                                 check a repository out in a project (or make a read-only one writable)

In a project's box the project is always that one. Options: --json.`;

const args = process.argv.slice(2);
const json = args.includes("--json");
const flag = (name: string) => {
	const i = args.indexOf(name);
	return i > -1 ? args[i + 1] : undefined;
};
const VALUED = new Set(["--project"]);
const positional = args.filter((a, i) => !a.startsWith("--") && !VALUED.has(args[i - 1]));

function fail(message: string, code = 1): never {
	if (json) console.log(JSON.stringify({ ok: false, error: message }));
	else console.error(`yard: ${message}`);
	process.exit(code);
}

const session = process.env.YARD_BOX_SESSION;
const runDir = process.env.YARD_RUN_DIR;
if (!session || !runDir) {
	if (positional.length === 0 || positional[0] === "help") {
		console.log(USAGE);
		process.exit(0);
	}
	fail("this yard runs inside a Yard box and works in a Yard terminal or agent turn. On your own machine, install the yard CLI (https://useyard.app/docs).", 2);
}

/** Leaves a request for the runner and waits for Yard's answer. */
async function ask(request: Record<string, unknown>, waitMs = 60_000): Promise<{ ok: boolean; data?: any; code?: string; error?: string }> {
	const dir = join(runDir, "cli");
	mkdirSync(dir, { recursive: true });
	const id = `${Date.now()}-${randomBytes(6).toString("hex")}`;
	// Written aside, then renamed: the runner never reads half a request.
	const tmp = join(dir, `.${id}.tmp`);
	writeFileSync(tmp, JSON.stringify({ session, request }), { mode: 0o600 });
	renameSync(tmp, join(dir, `${id}.json`));
	const resultFile = join(dir, `${id}.result.json`);
	const until = Date.now() + waitMs;
	while (Date.now() < until) {
		if (existsSync(resultFile)) {
			try {
				const result = JSON.parse(readFileSync(resultFile, "utf8"));
				rmSync(resultFile, { force: true });
				return result;
			} catch {
				// Not all there yet.
			}
		}
		await Bun.sleep(150);
	}
	rmSync(join(dir, `${id}.json`), { force: true });
	fail("Yard did not answer. Is the runner connected? Try again in a moment.");
}

/** "3 min ago" for an ISO time. */
function ago(iso: string): string {
	const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
	if (!Number.isFinite(s)) return "";
	if (s < 60) return "just now";
	if (s < 3600) return `${Math.floor(s / 60)} min ago`;
	if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
	return `${Math.floor(s / 86_400)} d ago`;
}

function done(result: { ok: boolean; data?: any; code?: string; error?: string }, print: (data: any) => void): never {
	if (json) {
		console.log(JSON.stringify(result));
		process.exit(result.ok ? 0 : 1);
	}
	if (!result.ok) fail(result.error ?? result.code ?? "refused");
	print(result.data);
	process.exit(0);
}

const table = (rows: string[][]) => {
	const widths = rows[0]?.map((_, i) => Math.max(...rows.map((r) => (r[i] ?? "").length))) ?? [];
	for (const row of rows) console.log(row.map((cell, i) => (i === row.length - 1 ? cell : cell.padEnd(widths[i]!))).join("  "));
};

const [group, command, target] = positional;
const project = flag("--project");

if (!group || group === "help" || args.includes("--help")) {
	console.log(USAGE);
	process.exit(0);
}

if (group === "whoami") {
	done(await ask({ op: "whoami" }), (d) => console.log(`${d.user ?? "?"}${d.email ? ` <${d.email}>` : ""} · ${d.role} in ${d.workspaceName} (${d.workspace})${d.project ? ` · project ${d.project}` : ""}`));
}

if (group === "repo" || group === "repos") {
	if ((command ?? "list") !== "list") fail("usage: yard repo list");
	// STATUS is what the repository's block on the canvas shows; an error says what failed and since when.
	const note = (r) => (r.status === "error" && r.error ? `${r.error}${r.errorAt ? ` · ${ago(r.errorAt)}` : ""}` : "");
	done(await ask({ op: "repos.list" }), (d) => {
		if (!d.repos.length) return console.log("No repositories are mounted in this workspace.");
		const notes = d.repos.some((r) => note(r));
		table([["REPO", "STATUS", "BRANCH", "NAME", ...(notes ? ["ERROR"] : [])], ...d.repos.map((r) => [r.repo, r.status, r.branch, r.fullName, ...(notes ? [note(r)] : [])])]);
	});
}

if (group === "project" || group === "projects") {
	if ((command ?? "list") !== "list") fail("usage: yard project list");
	done(await ask({ op: "projects.list" }), (d) => (d.projects.length ? table([["PROJECT", "STATUS", "TITLE"], ...d.projects.map((p) => [p.project, p.status, p.title])]) : console.log("No open projects.")));
}

if (group === "worktree" || group === "worktrees") {
	const showList = (d) => (d.worktrees.length ? table([["REPO", "MODE", "BRANCH", "PATH"], ...d.worktrees.map((w) => [w.repo, w.mode, w.branch, `~/workspace/${d.project}/${w.repo}`])]) : console.log(`The project ${d.project} has no repositories yet: yard worktree add <repo>.`));
	if ((command ?? "list") === "list") done(await ask({ op: "worktrees.list", ...(project ? { project } : {}) }), showList);
	if (command === "add") {
		if (!target) fail("usage: yard worktree add <repo> [--readonly] [--project <name>]   (yard repo list shows the repositories)");
		const readonly = args.includes("--readonly");
		if (!json) console.error(`Checking ${target} out${readonly ? " read-only" : ""}…`);
		const result = await ask({ op: "worktrees.add", repo: target, ...(readonly ? { readonly: true } : {}), ...(project ? { project } : {}) });
		if (result.ok && result.data?.pending) {
			// Still cloning: Yard carries on and the checkout appears in the project's list.
			const until = Date.now() + 15 * 60_000;
			while (Date.now() < until) {
				await Bun.sleep(3_000);
				const list = await ask({ op: "worktrees.list", project: result.data.project });
				const found = list.ok ? list.data.worktrees.find((w) => w.repo === target && (readonly || w.mode === "worktree")) : null;
				if (found) done({ ok: true, data: { project: result.data.project, repo: target, mode: found.mode, branch: found.branch, path: `~/workspace/${result.data.project}/${target}` } }, (d) => console.log(`${d.repo} is checked out at ${d.path} (${d.mode}, ${d.branch}).`));
			}
			fail(`${target} is not checked out yet; yard worktree list shows when it is.`);
		}
		done(result, (d) => console.log(`${d.repo} is checked out at ${d.path} (${d.mode}, ${d.branch}).`));
	}
	fail("usage: yard worktree list | add <repo>");
}

fail(`unknown command ${group}\n\n${USAGE}`);
