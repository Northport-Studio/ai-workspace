/** `yard org …` and `yard workspace …`: working with an instance's workspaces from a terminal. */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { explain, type Session, session, unwrap } from "./api.ts";
import { setOrg } from "./credentials.ts";
import { arg, fail, has, positionals, say } from "./util.ts";

const VALUE_FLAGS = ["api", "org", "to", "project"];

async function orgsOf(s: Session) {
	return (await unwrap(s.client.GET("/v1/auth/me"))).orgs;
}

/** The org a command is about: `--org`, the one `yard org use` picked, or the only one. */
export async function orgOf(s: Session): Promise<string> {
	if (s.org) return s.org;
	const orgs = await orgsOf(s);
	if (orgs.length === 1) return orgs[0]!.slug;
	throw new Error(orgs.length ? `you are in ${orgs.length} organizations: pick one with --org <slug> or yard org use <slug>` : "you are in no organization yet");
}

/** A workspace by id (`ws_…`) or by its slug in the current org. */
export async function workspaceOf(s: Session, ref: string | undefined) {
	if (!ref) throw new Error("which workspace? Give its name as `yard workspace list` shows it");
	if (ref.startsWith("ws_")) return unwrap(s.client.GET("/v1/workspaces/{ws}", { params: { path: { ws: ref } } }));
	const org = await orgOf(s);
	return unwrap(s.client.GET("/v1/orgs/{org}/workspaces/{slug}", { params: { path: { org, slug: ref } } }));
}

/** The workspace a command is about: `--workspace <slug|ws_…>`, or `$YARD_WORKSPACE` inside a workspace's box. */
export async function currentWorkspace(s: Session) {
	const ref = arg("workspace") ?? process.env.YARD_WORKSPACE;
	if (!ref) throw new Error("which workspace? Give --workspace <slug>, as `yard workspace list` shows it");
	return workspaceOf(s, ref);
}

/** A project of the workspace by its id (`ctr_…`) or its folder name, as the API takes it: the id. */
export async function projectIdOf(s: Session, ws: string, ref: string): Promise<string> {
	if (ref.startsWith("ctr_")) return ref;
	return (await unwrap(s.client.GET("/v1/workspaces/{ws}/containers/by-slug/{slug}", { params: { path: { ws, slug: ref } } }))).id;
}

const run = async (work: () => Promise<number>): Promise<number> => {
	try {
		return await work();
	} catch (err) {
		fail(explain(err));
		return 1;
	}
};

export function orgCommand(): Promise<number> {
	const [action, slug] = positionals(1, VALUE_FLAGS);
	return run(async () => {
		const s = await session();
		if (action === "use") {
			const orgs = await orgsOf(s);
			const found = orgs.find((o) => o.slug === slug || o.id === slug);
			if (!found) throw new Error(`no organization ${slug ?? ""} here. Yours: ${orgs.map((o) => o.slug).join(", ") || "none"}`);
			setOrg(s.apiUrl, found.slug);
			say(`commands now use ${found.name} (${found.slug}).`);
			return 0;
		}
		if (action && action !== "list") throw new Error("usage: yard org list | yard org use <slug>");
		const orgs = await orgsOf(s);
		if (has("json")) say(JSON.stringify(orgs, null, 2));
		else for (const o of orgs) say(`${o.slug === s.org ? "*" : " "} ${o.slug.padEnd(24)} ${o.name}`);
		return 0;
	});
}

export function workspaceCommand(): Promise<number> {
	const [action, ...rest] = positionals(1, VALUE_FLAGS);
	return run(async () => {
		const s = await session();
		switch (action) {
			case undefined:
			case "list": {
				const org = await orgOf(s);
				const list = (await unwrap(s.client.GET("/v1/orgs/{org}/workspaces", { params: { path: { org } } }))).workspaces;
				if (has("json")) say(JSON.stringify(list, null, 2));
				else for (const w of list) say(`${w.slug.padEnd(28)} ${w.status.padEnd(13)} ${w.runner ? `${w.runner.name}${w.runner.online ? "" : " (offline)"}` : "-"}  ${w.name}`);
				return 0;
			}
			case "status": {
				const w = await workspaceOf(s, rest[0]);
				if (has("json")) say(JSON.stringify(w, null, 2));
				else say(`${w.name} (${w.slug}) · ${w.status} · computer ${w.runner ? `${w.runner.name}${w.runner.online ? " online" : " offline"}` : "none"} · you are ${w.role}`);
				return 0;
			}
			case "shell":
				return shell(s, await workspaceOf(s, rest[0]));
			case "pull":
				return pull(s, await workspaceOf(s, rest[0]), rest[1] ?? "", arg("to") ?? ".");
			case "push":
				return push(s, await workspaceOf(s, rest[0]), rest[1], rest[2]);
			default:
				throw new Error("usage: yard workspace list | status <ws> | shell <ws> [--project <slug>] | pull <ws> [path] [--to dir] | push <ws> <local> [path]");
		}
	});
}

type Ws = { id: string; slug: string };

/** A shell in the workspace's box, in this terminal, through the API's terminal socket. */
async function shell(s: Session, ws: Ws): Promise<number> {
	const project = arg("project");
	const term = await unwrap(s.client.POST("/v1/workspaces/{ws}/terminals", { params: { path: { ws: ws.id } }, body: project ? { container: project } : {} }));
	const cols = process.stdout.columns || 80;
	const rows = process.stdout.rows || 24;
	const socket = new WebSocket(`${s.apiUrl.replace(/^http/, "ws")}/ws/terminals/${term.id}?cols=${cols}&rows=${rows}`, { headers: { authorization: `Bearer ${s.key}` } } as never);
	return new Promise<number>((done) => {
		const stdin = process.stdin;
		const send = (message: object) => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(message));
		const onInput = (chunk: Buffer) => send({ type: "input", data: chunk.toString("utf8") });
		const onResize = () => send({ type: "resize", cols: process.stdout.columns || 80, rows: process.stdout.rows || 24 });
		const restore = () => {
			stdin.off("data", onInput);
			process.stdout.off("resize", onResize);
			if (stdin.isTTY) stdin.setRawMode(false);
			stdin.pause();
		};
		socket.addEventListener("open", () => {
			if (stdin.isTTY) stdin.setRawMode(true);
			stdin.resume();
			stdin.on("data", onInput);
			process.stdout.on("resize", onResize);
		});
		socket.addEventListener("message", (event) => {
			const frame = JSON.parse(String(event.data)) as { type: string; data?: string; message?: string };
			if (frame.type === "output" && frame.data) process.stdout.write(Buffer.from(frame.data, "base64"));
			else if (frame.type === "system" && frame.message) process.stderr.write(`\r\n${frame.message}\r\n`);
		});
		socket.addEventListener("close", (event) => {
			restore();
			if (event.code !== 1000 && event.reason !== "process_exited") fail(event.reason === "runner_offline" ? "the workspace's computer is offline" : `the terminal closed (${event.code} ${event.reason})`);
			done(event.code === 1000 || event.reason === "process_exited" ? 0 : 1);
		});
	});
}

/** A path under `base` for a workspace path, or null when it would leave `base`. */
function localPath(base: string, path: string): string | null {
	const target = resolve(base, path);
	return target === base || target.startsWith(base + sep) ? target : null;
}

/** Copies a file or a folder of the workspace to this machine. */
async function pull(s: Session, ws: Ws, path: string, to: string): Promise<number> {
	const base = resolve(to);
	const prefix = path.replace(/^\/+|\/+$/g, "");
	const listed = (await unwrap(s.client.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws: ws.id }, query: { scope: "workspace" } } }))).files;
	const wanted = listed.filter((f) => !prefix || f === prefix || f.startsWith(`${prefix}/`));
	if (!wanted.length) throw new Error(`nothing at ${prefix || "/"} in ${ws.slug}`);
	let count = 0;
	for (const file of wanted) {
		const rel = prefix && file !== prefix ? relative(prefix, file) : prefix ? file.split("/").pop()! : file;
		const target = localPath(base, rel);
		if (!target) continue;
		const res = await s.raw(`/v1/workspaces/${ws.id}/file?path=${encodeURIComponent(file)}`);
		if (!res.ok) throw new Error(`reading ${file} answered ${res.status}`);
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, Buffer.from(await res.arrayBuffer()));
		count++;
	}
	say(`pulled ${count} ${count === 1 ? "file" : "files"} into ${base}`);
	return 0;
}

const isText = (bytes: Buffer) => !bytes.subarray(0, 8000).includes(0);

/** Copies a local file or folder (text files) into the workspace. Changes made there meanwhile are merged, not overwritten. */
async function push(s: Session, ws: Ws, local: string | undefined, path: string | undefined): Promise<number> {
	if (!local || !existsSync(local)) throw new Error("usage: yard workspace push <ws> <local file or folder> [path in the workspace]");
	const root = resolve(local);
	const files = statSync(root).isDirectory() ? walk(root) : [root];
	const into = (path ?? (statSync(root).isDirectory() ? "" : root.split(sep).pop()!)).replace(/^\/+|\/+$/g, "");
	let count = 0;
	for (const file of files) {
		const bytes = readFileSync(file);
		const rel = statSync(root).isDirectory() ? relative(root, file).split(sep).join("/") : "";
		const target = [into, rel].filter(Boolean).join("/");
		if (!isText(bytes)) {
			fail(`skipped ${target}: binary files are uploaded on the canvas for now`);
			continue;
		}
		await unwrap(s.client.PUT("/v1/workspaces/{ws}/fs/file", { params: { path: { ws: ws.id }, query: { scope: "workspace", path: target } }, body: { content: bytes.toString("utf8") } }));
		count++;
	}
	say(`pushed ${count} ${count === 1 ? "file" : "files"} to ${ws.slug}`);
	return 0;
}

function walk(dir: string): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (entry.name === ".git" || entry.name === "node_modules") continue;
		const full = join(dir, entry.name);
		if (entry.isDirectory()) out.push(...walk(full));
		else if (entry.isFile()) out.push(full);
	}
	return out;
}
