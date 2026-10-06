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
 *   yard worktree fetch [<repo>] [--project <name>]
 *   yard app list | start | stop | restart | reset | logs | db | config | ticket
 *   yard criteria [tick <n> [--note "…"] | open <n> "<reason>"]
 *   yard check -- <command…>
 *
 * It holds no API key and makes no network call. It leaves a request in
 * `$YARD_RUN_DIR/cli/`, the runner relays it to Yard over its own link
 * (`apps/runner/src/box/cli-relay.ts`), and Yard answers for the person and
 * workspace `$YARD_BOX_SESSION` names, and nothing else. `--json` prints the
 * answer as one line of JSON.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { randomBytes } from "node:crypto";

const USAGE = `yard — this Yard workspace, from inside its box

  yard whoami                                    who this shell or agent acts as, and where
  yard repo list                                 repositories mounted in the workspace
  yard project list                              open projects
  yard worktree list [--project <name>]          checkouts of a project
  yard worktree add <repo> [--readonly] [--project <name>]
                                                 check a repository out in a project (or make a read-only one writable)
  yard worktree fetch [<repo>] [--project <name>]
                                                 refresh origin/* in a project's checkouts (Yard fetches for you)

  yard app list                                  apps of this project: state, URLs, "not on this branch"
  yard app start|stop|restart [<repo>/<app>|--all]
  yard app reset [<repo>/<app>|--all] [--keep-data]
  yard app logs <repo>/<app> [--tail 200] [--follow]
  yard app db tables <repo>/<app>
  yard app db rows <repo>/<app> <table> [--limit 50] [--offset 0]
  yard app db query <repo>/<app> "<select …>"    read only; writes are refused
  yard app config show [<repo>]                  the resolved config, with the layer each app comes from
  yard app config set <repo> <file.json>         write a project-layer app ({ "name", "spec" } or { "apps": [...] }); people promote it
  yard app ticket <url>                          a short-lived header for curl / yard-shot to open a team app

  yard criteria                                  the spec's acceptance criteria, numbered, with what is ticked
  yard criteria tick <n> [--note "<how>"]        tick criterion n once it is verified; Yard keeps it with the worktrees' commits
  yard criteria open <n> "<reason>"              untick criterion n, with the reason it is open
  yard check -- <command…>                       run a check; its exit code, time and output tail are kept with the commits

In a project's box the project is always that one. Options: --json.`;

const args = process.argv.slice(2);
// After `--` everything is the command of `yard check`, never yard's own.
const dashes = args.indexOf("--");
const own = dashes > -1 ? args.slice(0, dashes) : args;
const json = own.includes("--json");
const flag = (name: string) => {
	const i = own.indexOf(name);
	return i > -1 ? own[i + 1] : undefined;
};
const VALUED = new Set(["--project", "--tail", "--limit", "--offset", "--note"]);
const positional = own.filter((a, i) => !a.startsWith("--") && !VALUED.has(own[i - 1]));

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
async function ask(request: Record<string, unknown>, waitMs = 60_000, soft = false): Promise<{ ok: boolean; data?: any; code?: string; error?: string }> {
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
	if (soft) return { ok: false, code: "no_answer", error: "Yard did not answer" };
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

if (!group || group === "help" || own.includes("--help")) {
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
	if (command === "fetch") {
		if (!json) console.error(`Fetching ${target ?? "every checkout"}…`);
		done(await ask({ op: "worktrees.fetch", ...(target ? { repo: target } : {}), ...(project ? { project } : {}) }), (d) =>
			table([["REPO", "BASE", "AHEAD", "BEHIND"], ...d.fetched.map((f) => [f.repo, f.base, String(f.ahead), String(f.behind)])]),
		);
	}
	fail("usage: yard worktree list | add <repo> | fetch [<repo>]");
}

if (group === "app" || group === "apps") {
	const scoped = project ? { project } : {};
	/** `<repo>/<app>` → the request's `app`. */
	const appRef = (ref: string | undefined, usage: string) => {
		const m = ref?.match(/^([A-Za-z0-9._-]+)\/([a-z0-9-]+)$/);
		if (!m) fail(`usage: ${usage}  (<repo>/<app>, as yard app list shows)`);
		return { repo: m[1], name: m[2] };
	};
	const showApps = (d) => {
		if (d.blocked) console.log(`! ${d.blocked}`);
		if (!d.apps.length) return console.log("This project has no apps yet. Propose one: yard app config set <repo> <file.json>.");
		table([
			["APP", "KIND", "FROM", "STATE", "URLS"],
			...d.apps.map((a) => [`${a.repo}/${a.name}`, a.spec.kind, a.source, a.missing.length ? "not on this branch" : (a.instance?.state ?? "not started"), (a.instance?.urls ?? []).map((u) => u.url).join(" ") || "-"]),
		]);
		for (const a of d.apps) if (a.instance?.error) console.log(`${a.repo}/${a.name}: ${a.instance.error}`);
	};
	const nInt = (v: string | undefined) => (v === undefined ? undefined : Number.parseInt(v, 10));
	if ((command ?? "list") === "list") done(await ask({ op: "apps.list", ...scoped }), showApps);
	if (command === "start" || command === "stop" || command === "restart" || command === "reset") {
		const all = args.includes("--all") || !target;
		const request = { op: `apps.${command}`, ...scoped, ...(all ? {} : { app: appRef(target, `yard app ${command} [<repo>/<app>|--all]`) }), ...(command === "reset" && args.includes("--keep-data") ? { keepData: true } : {}) };
		// Packing and building can take a while: Yard answers `pending` and the states are read until they settle.
		const result = await ask(request, 10 * 60_000);
		if (result.ok && result.data?.pending) {
			console.log("Working on it (packing the source and handing it to the hoster)…");
			const until = Date.now() + 10 * 60_000;
			for (;;) {
				await Bun.sleep(3000);
				const list = await ask({ op: "apps.list", ...scoped });
				const busy = list.ok && list.data.apps.some((a) => ["pending", "fetching", "building", "starting"].includes(a.instance?.state));
				if (!list.ok || !busy || Date.now() > until) done(list, showApps);
			}
		}
		done(result, showApps);
	}
	if (command === "logs") {
		const app = appRef(target, "yard app logs <repo>/<app> [--tail 200] [--follow]");
		const print = (lines) => {
			for (const l of lines) console.log(l.stream === "run" ? l.text : `[${l.stream}] ${l.text}`);
		};
		const first = await ask({ op: "apps.logs", ...scoped, app, tail: nInt(flag("--tail")) ?? 200 });
		if (!first.ok || !args.includes("--follow")) done(first, (d) => print(d.lines));
		print(first.data.lines);
		let since = first.data.lines.at(-1)?.seq ?? 0;
		for (;;) {
			await Bun.sleep(1500);
			const next = await ask({ op: "apps.logs", ...scoped, app, since, tail: 2000 });
			if (!next.ok) fail(next.error ?? "refused");
			const fresh = next.data.lines.filter((l) => l.seq > since);
			print(fresh);
			since = fresh.at(-1)?.seq ?? since;
		}
	}
	if (command === "db") {
		const [, , sub, ref, extra] = positional;
		const printRows = (d) => {
			if (!d.rows.length) console.log("(no rows)");
			else table([d.columns, ...d.rows.map((r) => r.map((v) => (v === null ? "NULL" : String(v).replace(/\s+/g, " ").slice(0, 80))))]);
			if (d.truncated) console.log("… more rows: use --offset / --limit, or a narrower query");
		};
		if (sub === "tables") done(await ask({ op: "apps.db.tables", ...scoped, app: appRef(ref, "yard app db tables <repo>/<app>") }), (d) => table([["SCHEMA", "TABLE", "ROWS"], ...d.tables.map((t) => [t.schema, t.name, t.rows === null ? "?" : String(t.rows)])]));
		if (sub === "rows") {
			if (!extra) fail("usage: yard app db rows <repo>/<app> <table> [--limit 50] [--offset 0]");
			done(await ask({ op: "apps.db.rows", ...scoped, app: appRef(ref, "yard app db rows <repo>/<app> <table>"), table: extra, limit: nInt(flag("--limit")) ?? 50, offset: nInt(flag("--offset")) ?? 0 }), printRows);
		}
		if (sub === "query") {
			if (!extra) fail('usage: yard app db query <repo>/<app> "<select …>"');
			done(await ask({ op: "apps.db.query", ...scoped, app: appRef(ref, "yard app db query <repo>/<app> <sql>"), sql: extra }, 30_000), printRows);
		}
		fail("usage: yard app db tables | rows | query");
	}
	if (command === "config") {
		const [, , sub, repo, file] = positional;
		if ((sub ?? "show") === "show") {
			done(await ask({ op: "apps.config.show", ...scoped, ...(repo ? { repo } : {}) }), (d) => {
				for (const a of d.apps) {
					console.log(`# ${a.repo}/${a.name} — from the ${a.source} layer${a.overrides ? ` (replaces the ${a.overrides} one)` : ""}${a.missing.length ? ` — not on this branch: ${a.missing.join(", ")} missing` : ""}`);
					console.log(JSON.stringify(a.spec, null, 2));
				}
				if (!d.apps.length) console.log("No apps.");
			});
		}
		if (sub === "set") {
			if (!repo || !file) fail("usage: yard app config set <repo> <file.json>");
			let parsed;
			try {
				parsed = JSON.parse(readFileSync(file, "utf8"));
			} catch (err) {
				fail(`cannot read ${file}: ${err.message}`);
			}
			const list = Array.isArray(parsed?.apps) ? parsed.apps : [parsed];
			const saved = [];
			for (const entry of list) {
				if (!entry?.name || !entry?.spec) fail('each app is { "name": "web", "spec": { "kind": "service", … } }');
				const result = await ask({ op: "apps.config.set", ...scoped, repo, name: entry.name, spec: entry.spec });
				if (!result.ok) done(result, () => {});
				saved.push(`${repo}/${entry.name}`);
			}
			done({ ok: true, data: { saved } }, (d) => console.log(`Saved ${d.saved.join(", ")} in this project. A person can Promote to workspace in the Apps tab.`));
		}
		fail("usage: yard app config show [<repo>] | set <repo> <file.json>");
	}
	if (command === "ticket") {
		if (!target) fail("usage: yard app ticket <url>");
		done(await ask({ op: "apps.ticket", ...scoped, url: target }), (d) => console.log(`x-yard-ticket: ${d.ticket}`));
	}
	fail("usage: yard app list | start | stop | restart | reset | logs | db | config | ticket");
}

/** The task directory: the project's own directory this command runs in (or under), else where it runs. */
function taskDir(): string {
	const name = process.env.YARD_CONTAINER;
	let dir = resolve(process.cwd());
	for (;;) {
		if (name && basename(dir) === name) return dir;
		const up = dirname(dir);
		if (up === dir) return process.cwd();
		dir = up;
	}
}

/** The HEAD of each worktree in the task directory, `{ "<repo>": "<sha>" }`: what was verified. */
function commits(): Record<string, string> {
	const root = taskDir();
	const out: Record<string, string> = {};
	let entries: string[] = [];
	try {
		entries = readdirSync(root);
	} catch {
		return out;
	}
	for (const name of entries.sort()) {
		if (name.startsWith(".") || !existsSync(join(root, name, ".git"))) continue;
		const res = Bun.spawnSync(["git", "-C", join(root, name), "rev-parse", "HEAD"], { stdout: "pipe", stderr: "pipe" });
		const sha = res.stdout.toString().trim();
		if (res.exitCode === 0 && /^[0-9a-f]{7,64}$/.test(sha)) out[name] = sha;
	}
	return out;
}

const short = (shas: Record<string, string> | null | undefined) => Object.entries(shas ?? {}).map(([repo, sha]) => `${repo}@${sha.slice(0, 7)}`).join(" ");

if (group === "criteria" || group === "criterion") {
	const scoped = project ? { project } : {};
	const index = (value: string | undefined, usage: string) => {
		const n = Number.parseInt(value ?? "", 10);
		if (!Number.isInteger(n) || n < 1 || String(n) !== value) fail(`usage: ${usage}  (yard criteria lists the numbers)`);
		return n;
	};
	if ((command ?? "list") === "list") {
		done(await ask({ op: "criteria.list", ...scoped }), (d) => {
			if (!d.items.length) return console.log("spec.md has no acceptance criteria (- [ ] items).");
			for (const item of d.items) {
				console.log(`${String(item.index).padStart(3)}. [${item.ticked ? "x" : " "}] ${item.text}${item.ticked && item.commits ? `  (${short(item.commits)})` : ""}`);
				if (!item.ticked && item.reason) console.log(`       Open: ${item.reason}`);
			}
			console.log(`\n${d.done}/${d.total} ticked${d.total > d.done ? ` · ${d.total - d.done} open` : ""}`);
			if (d.lastCheck) console.log(`Last check: ${d.lastCheck.command} · ${d.lastCheck.ok ? "passed" : `failed (exit ${d.lastCheck.exitCode})`} · ${ago(d.lastCheck.at)}${Object.keys(d.lastCheck.commits).length ? ` · ${short(d.lastCheck.commits)}` : ""}`);
		});
	}
	if (command === "tick") {
		const n = index(target, 'yard criteria tick <n> [--note "<how it was verified>"]');
		const note = flag("--note");
		const at = commits();
		done(await ask({ op: "criteria.tick", ...scoped, index: n, ...(note ? { note } : {}), commits: at }), (d) => console.log(`Ticked ${d.index}. ${d.text}${Object.keys(at).length ? ` (${short(at)})` : ""} · ${d.done}/${d.total} ticked`));
	}
	if (command === "open" || command === "untick") {
		const n = index(target, 'yard criteria open <n> "<reason>"');
		const reason = positional[3];
		if (!reason?.trim()) fail('usage: yard criteria open <n> "<reason>"  (say why it is open)');
		done(await ask({ op: "criteria.untick", ...scoped, index: n, reason }), (d) => console.log(`Open: ${d.index}. ${d.text} · ${d.done}/${d.total} ticked`));
	}
	fail('usage: yard criteria | tick <n> [--note "…"] | open <n> "<reason>"');
}

if (group === "check") {
	const argv = dashes > -1 ? args.slice(dashes + 1) : [];
	if (!argv.length) fail("usage: yard check -- <command…>   (e.g. yard check -- bun run check)");
	const command = argv.join(" ");
	const at = commits();
	const started = Date.now();
	/** The last ~4 kB of what it printed, both streams in the order they came. */
	let tail = "";
	const keep = (chunk: Uint8Array) => {
		tail = (tail + new TextDecoder().decode(chunk)).slice(-4096);
	};
	// One argument is a shell line ("bun run check && bun test"); several are the command and its arguments.
	const proc = Bun.spawn(argv.length === 1 ? ["sh", "-c", argv[0]!] : argv, { stdin: "inherit", stdout: "pipe", stderr: "pipe" });
	const pump = async (stream: ReadableStream<Uint8Array>, to: NodeJS.WriteStream) => {
		for await (const chunk of stream) {
			to.write(chunk);
			keep(chunk);
		}
	};
	await Promise.all([pump(proc.stdout, process.stdout), pump(proc.stderr, process.stderr)]);
	const exitCode = await proc.exited;
	const durationMs = Date.now() - started;
	const result = await ask({ op: "checks.record", ...(project ? { project } : {}), command: command.slice(0, 2000), exitCode, durationMs, outputTail: tail, commits: at }, 30_000, true).catch(() => null);
	const kept = result?.ok ? "" : ` (not recorded in Yard${result?.error ? `: ${result.error}` : ""})`;
	console.error(`yard check: ${command} · ${exitCode === 0 ? "passed" : `failed (exit ${exitCode})`} · ${(durationMs / 1000).toFixed(1)} s${Object.keys(at).length ? ` · ${short(at)}` : ""}${kept}`);
	process.exit(exitCode);
}

fail(`unknown command ${group}\n\n${USAGE}`);
