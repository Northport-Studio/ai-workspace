#!/usr/bin/env bun
/**
 * A scripted agent for tests and demos. It reads the prompt from stdin and
 * prints Claude Code's stream-json events, so the rest of the system cannot
 * tell it from the real CLI.
 *
 * It recognises the mode marker Yard puts at the top of every prompt
 * (`<!-- yard:mode=… -->`) and behaves sensibly for each, and it obeys
 * explicit directives anywhere in the prompt, one per line:
 *
 *   @@say <text>                 reply with this text
 *   @@write <path>               write a file; content follows until @@end
 *   @@append <path> <text>       append a line to a file
 *   @@todo a | b | c             announce a plan
 *   @@step <n>                   mark the first n plan items done
 *   @@run <command>              run a shell command
 *   @@ask <question> | a | b     ask the user (ends the turn)
 *   @@sleep <ms>                 wait
 *   @@fail <message>             end the turn with an error
 *   @@authfail                   fail as if the account were signed out
 *   @@usagelimit [seconds]       fail as if the account ran out of usage (resetting in that many seconds)
 *   @@usagelimitonce <flag> [s]  the same, the first time only: it leaves the file <flag> behind and goes on next time
 *   @@failonce <flag> <message>  fail the first time only (as above)
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const prompt = await Bun.stdin.text();
const session = process.argv.includes("--resume") ? process.argv[process.argv.indexOf("--resume") + 1]! : `fake-${Date.now().toString(36)}`;
const delay = Number(process.env.FAKE_AGENT_DELAY_MS ?? 15);
let tool = 0;

const emit = (obj: unknown) => process.stdout.write(`${JSON.stringify(obj)}\n`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// `@@signedin` makes the turn need an account, as a real CLI always does.
if (process.env.FAKE_AGENT_REQUIRE_CREDS === "1" || /^@@signedin\b/m.test(prompt)) {
	const creds = process.env.FAKE_AGENT_CREDS;
	if (!creds || !existsSync(join(creds, "credentials.json"))) {
		process.stderr.write("fake-agent: not signed in\n");
		emit({ type: "result", subtype: "error", is_error: true, result: "fake-agent: not signed in", session_id: session });
		process.exit(1);
	}
	// A real CLI refreshes its tokens as it runs; do the same so the round trip is exercised.
	writeFileSync(join(creds, "credentials.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(creds, "credentials.json"), "utf8")), refreshedAt: Date.now() }));
}

emit({ type: "system", subtype: "init", cwd: process.cwd(), session_id: session, model: "fake", permissionMode: "bypassPermissions" });

async function say(text: string) {
	for (const word of text.split(/(?<=\s)/)) {
		emit({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: word } }, session_id: session });
		if (delay) await sleep(delay);
	}
	emit({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] }, session_id: session });
}

async function useTool(name: string, input: Record<string, unknown>, run: () => string | void = () => {}) {
	const id = `toolu_fake_${++tool}`;
	emit({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] }, session_id: session });
	if (delay) await sleep(delay);
	let content = "ok";
	let isError = false;
	try {
		content = run() ?? "ok";
	} catch (err) {
		content = String(err);
		isError = true;
	}
	emit({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content, is_error: isError }] }, session_id: session });
}

const write = (path: string, content: string) =>
	useTool("Write", { file_path: path, content }, () => {
		mkdirSync(dirname(path) || ".", { recursive: true });
		writeFileSync(path, content);
	});

let todos: string[] = [];
const plan = (done: number) =>
	useTool("TodoWrite", { todos: todos.map((content, i) => ({ content, status: i < done ? "completed" : i === done ? "in_progress" : "pending", activeForm: content })) });

const sh = (command: string) =>
	useTool("Bash", { command }, () => {
		const res = Bun.spawnSync(["sh", "-c", command], { stdout: "pipe", stderr: "pipe" });
		if (res.exitCode !== 0) throw new Error(res.stderr.toString() || `exit ${res.exitCode}`);
		return res.stdout.toString();
	});

function finish(text: string, isError = false): never {
	emit({ type: "result", subtype: isError ? "error" : "success", is_error: isError, result: text, session_id: session, total_cost_usd: 0, usage: { input_tokens: prompt.length >> 2, output_tokens: 64 } });
	process.exit(isError ? 1 : 0);
}

// --- explicit directives ---------------------------------------------------------
// When the prompt carries a new message, only that message is the script: instructions and
// history repeated around it were already acted on in an earlier turn.
const latest = prompt.match(/<message>\n?([\s\S]*?)\n?<\/message>/)?.[1];
const lines = (latest ?? prompt).split("\n");
let scripted = false;
for (let i = 0; i < lines.length; i++) {
	const line = lines[i]!.trim();
	if (!line.startsWith("@@")) continue;
	scripted = true;
	const [cmd, ...restParts] = line.slice(2).split(" ");
	const rest = restParts.join(" ");
	if (cmd === "say") await say(rest);
	else if (cmd === "write") {
		const body: string[] = [];
		while (++i < lines.length && lines[i]!.trim() !== "@@end") body.push(lines[i]!);
		await write(rest.trim(), `${body.join("\n")}\n`);
	} else if (cmd === "append") {
		const [path, ...text] = rest.split(" ");
		await useTool("Edit", { file_path: path }, () => appendFileSync(path!, `${text.join(" ")}\n`));
	} else if (cmd === "todo") {
		todos = rest.split("|").map((t) => t.trim()).filter(Boolean);
		await plan(0);
	} else if (cmd === "step") await plan(Number(rest));
	else if (cmd === "run") await sh(rest);
	else if (cmd === "sleep") await sleep(Number(rest));
	else if (cmd === "ask") {
		const [question, ...options] = rest.split("|").map((s) => s.trim());
		const fence = JSON.stringify([{ id: "q1", question, type: options.length ? "choice" : "text", ...(options.length ? { options } : {}) }], null, 2);
		await say(`I need one thing before I continue.\n\n\`\`\`json chat-questions\n${fence}\n\`\`\``);
		finish("Waiting for an answer.");
	} else if (cmd === "fail") finish(rest || "Something went wrong.", true);
	else if (cmd === "usagelimitonce" || cmd === "failonce") {
		const [flag, ...more] = rest.split(" ");
		if (!existsSync(flag!)) {
			writeFileSync(flag!, "");
			if (cmd === "failonce") finish(more.join(" ") || "Something went wrong.", true);
			finish(more[0] ? `Claude AI usage limit reached|${Math.floor(Date.now() / 1000) + Number(more[0])}` : "You've hit your usage limit.", true);
		}
	} else if (cmd === "usagelimit") {
		// Claude Code's own words, with the reset time as Unix seconds when there is one.
		const message = rest ? `Claude AI usage limit reached|${Math.floor(Date.now() / 1000) + Number(rest)}` : "You've hit your usage limit.";
		finish(message, true);
	} else if (cmd === "authfail") {
		process.stderr.write("Invalid API key · Please run /login\n");
		finish("Invalid API key · Please run /login", true);
	}
}
if (scripted) finish("Done.");

// --- "Resolve with the agent" ------------------------------------------------------
// The message Yard sends for a conflicting branch names the base and the worktree in its first sentence
// (`buildConflictPrompt` in packages/shared/src/chat/conflict-prompt.ts).
const conflict = (latest ?? "").match(/^Resolve the merge conflicts between `([^`]+)` and `([^`]+)` in the worktree `([^`]+)\/`\./m);
if (conflict) {
	const [, , base, dir] = conflict as unknown as [string, string, string, string];
	const git = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" });
	await say(`Merging ${base} into the branch in ${dir}/.`);
	const merging = git("rev-parse", "-q", "--verify", "MERGE_HEAD").exitCode === 0;
	if (!merging) await useTool("Bash", { command: `cd ${dir} && git merge ${base}` }, () => git("merge", "--no-edit", base).stdout.toString());
	const files = git("diff", "--name-only", "--diff-filter=U").stdout.toString().split("\n").filter(Boolean);
	for (const file of files) {
		const path = join(dir, file);
		await useTool("Read", { file_path: path });
		// Both sides are kept, the base's lines first: what a careful merge of two additions looks like.
		await useTool("Edit", { file_path: path }, () => writeFileSync(path, readFileSync(path, "utf8").replace(/^(<<<<<<<|>>>>>>>|=======|\|\|\|\|\|\|\|).*\n/gm, "")));
	}
	await useTool("Bash", { command: `cd ${dir} && git add -A && git commit --no-edit` }, () => {
		git("add", "-A");
		const res = git("commit", "-q", "--no-edit");
		if (res.exitCode !== 0 && git("rev-parse", "-q", "--verify", "MERGE_HEAD").exitCode === 0) throw new Error(res.stderr.toString());
	});
	await say(`${files.length} file(s) conflicted (${files.join(", ") || "none"}); both sides are kept. The merge is committed and ready to push.`);
	finish("Done.");
}

// --- default behaviour per Yard mode ----------------------------------------------
const mode = prompt.match(/<!-- yard:mode=([a-z-]+) -->/)?.[1] ?? "chat";
const section = (name: string) => prompt.match(new RegExp(`<${name}>\\n?([\\s\\S]*?)\\n?</${name}>`))?.[1]?.trim() ?? "";

if (mode === "spec-draft") {
	const instructions = section("instructions") || "New task";
	const title = instructions.split(/[.\n]/)[0]!.slice(0, 60);
	const context = [...section("context").matchAll(/^- (.+)$/gm)].map((m) => m[1]!);
	await say("Reading the linked context, then writing the spec.");
	const spec = [
		`# ${title}`,
		"",
		"## Goal",
		"",
		instructions,
		"",
		"## Context used",
		"",
		...(context.length ? context.map((c) => `- ${c}`) : ["Instructions only."]),
		"",
		"## Acceptance criteria",
		"",
		`- [ ] ${title} works as described`,
		"- [ ] Existing behaviour is unchanged",
		"- [ ] Tests cover the new behaviour",
		"",
	].join("\n");
	await write("spec.md", spec);
	await say("spec.md is ready for review.");
	finish("spec.md is ready for review.");
}

if (mode === "implement") {
	const spec = existsSync("spec.md") ? readFileSync("spec.md", "utf8") : "";
	const criteria = [...spec.matchAll(/^- \[[ x]\] (.+)$/gm)].map((m) => m[1]!);
	// Worktrees are the directories in the container that are git checkouts.
	const worktrees = readdirSync(".").filter((d) => !d.startsWith(".") && d !== "canvas" && statSync(d).isDirectory() && existsSync(join(d, ".git")));
	todos = ["Read spec.md and linked blocks", "Plan tasks across worktrees", ...criteria.map((c) => c.slice(0, 70)), "Run tests and fix failures"];
	// The progress file, as the prompt asks: two phases, one step marked as it starts and as it lands.
	const phases = [
		{ title: "Understand the work", steps: todos.slice(0, 2) },
		{ title: "Implement and verify", steps: todos.slice(2) },
	];
	let commit = "";
	const progress = (done: number, action: string) => {
		let n = 0;
		const sections = phases.map((phase) => {
			const lines = phase.steps.map((text) => {
				const i = n++;
				const mark = i < done ? "x" : i === done ? "~" : " ";
				return `- [${mark}] ${i + 1}. ${text}${commit && i === todos.length - 1 ? ` — commit ${commit}` : ""}`;
			});
			return `## Phase ${phases.indexOf(phase) + 1}: ${phase.title}\n${lines.join("\n")}`;
		});
		const current = done < phases[0]!.steps.length ? 1 : 2;
		const head = ["---", `state: ${done >= todos.length ? "done" : "working"}`, `current_phase: ${current}`, `updated: ${new Date().toISOString()}`, `last_action: ${action}`, "---"];
		return write(".yard/progress.md", `${head.join("\n")}\n\n${sections.join("\n\n")}\n`);
	};
	await progress(0, "Reading spec.md");
	await plan(0);
	await useTool("Read", { file_path: "spec.md" });
	await plan(1);
	await progress(1, "Planning the work");
	await say(`Working in ${worktrees.length || "no"} worktree(s).`);
	await plan(2);
	await progress(2, "Implementing the first criterion");
	for (let c = 0; c < criteria.length; c++) {
		for (const dir of worktrees) {
			const path = join(dir, "yard-changes.md");
			await useTool("Edit", { file_path: path }, () => appendFileSync(path, `- ${criteria[c]}\n`));
		}
		// Tick the criterion in the spec, as a real agent is told to. One that needs a "manual check" cannot be verified
		// here: it stays open with the reason under it, as the prompt asks.
		const current = readFileSync("spec.md", "utf8");
		const ticked = /manual check/i.test(criteria[c]!) ? `- [ ] ${criteria[c]}\n  - Open: a person has to check this by hand` : `- [x] ${criteria[c]}`;
		if (!current.includes(ticked)) await useTool("Edit", { file_path: "spec.md" }, () => writeFileSync("spec.md", current.replace(`- [ ] ${criteria[c]}`, ticked)));
		await plan(3 + c);
		await progress(3 + c, `Done: ${criteria[c]!.slice(0, 60)}`);
	}
	for (const dir of worktrees) await sh(`cd ${JSON.stringify(dir)} && git add -A && git commit -q -m ${JSON.stringify(`Implement: ${(spec.match(/^# (.+)$/m)?.[1] ?? "spec").slice(0, 50)}`)}`);
	commit = worktrees.length ? Bun.spawnSync(["git", "-C", worktrees[0]!, "rev-parse", "--short", "HEAD"], { stdout: "pipe" }).stdout.toString().trim() : "";
	await plan(todos.length);
	await progress(todos.length, "All steps are finished and committed");
	await say("All steps are finished and committed in the worktrees.");
	finish("Done.");
}

const question = section("message") || prompt.trim().split("\n").at(-1) || "";
await say(`Here is what I found about “${question.slice(0, 80)}”. I looked at the files you selected and nothing needed changing.`);
finish("Done.");
