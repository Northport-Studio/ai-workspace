/**
 * App instances on this runner's hosting: one container per instance
 * (`hostedNames.container`), on the project's network with the alias
 * `<app>-<repo>`, so siblings reach each other by name and two repositories
 * may both have an app called `web`.
 *
 * A start goes pending → fetching → building → starting → running (or
 * error), each step an `app.status` event:
 *
 * - `service`: a one-shot build container from `baseImage` gets the source
 *   at /app (`docker cp`, links stay links), runs `setup && build` in
 *   /app/<workdir>, and is committed as `yard-img-<instance>:<sha>`; the app
 *   container runs `start` from that image.
 * - `static`: the same build, then a small image that serves `publishDir`
 *   with busybox `httpd` on the spec's port.
 * - `dockerfile`: `docker build` of the extracted source's workdir.
 * - `database`: the engine's official image with its volumes and the
 *   credentials the API sent; nothing is published on the host.
 *
 * What was built is remembered per instance (`state.json`: the sha and a
 * hash of what shapes the build), so a restart with the same source does
 * not build again. The route goes live only after the health check.
 */
import { QuotaError, type QuotaLedger } from "../quota.ts";
import { DB_ENGINES, DEFAULT_BASE_IMAGE, type HostedAppRequest, type HostedInstanceState, type HostedInstanceStatus, hostedNames } from "@yard/shared/protocol";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { log } from "../log.ts";
import { writeFileAtomic } from "../persist.ts";
import { RpcError } from "../rpc.ts";
import { NetworkPoolExhausted } from "../net-pool.ts";
import { type Docker, type DockerStream, ensureNetwork, envArgs, imageExists, inspectContainer, removeContainer } from "./docker.ts";
import type { AppLogs } from "./logs.ts";
import { extractTar, fetchSource, missingPaths, readTar, requiredPaths } from "./preflight.ts";
import { appRoutes, type HostingProxy } from "./proxy.ts";
import { PUBLISHED_PREFIX } from "./published.ts";

/** Serves a static app's files. */
export const STATIC_IMAGE = "busybox:1.36";
const RESTART_POLICY = "on-failure:5";
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** How long a start waits for the apps it depends on (their builds included) before it gives up. */
const DEPENDENCY_WAIT_MS = 30 * 60_000;
/** The one-off container an instance's release step runs in. */
const releaseContainer = (id: string) => `yard-release-${id.replace(/_/g, "-")}`;

/** The name siblings use for an app on the project network. */
export const appAlias = (app: string, repo: string) => `${app}-${repo}`.toLowerCase().replace(/[^a-z0-9-]/g, "-");

export interface Probe {
	http(url: string): Promise<boolean>;
	tcp(host: string, port: number): Promise<boolean>;
}

/** Probes from this machine straight to the container's address on its bridge network (Linux; a runner in a container joins that network first). */
export const hostProbe: Probe = {
	async http(url) {
		try {
			const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(3000) });
			await r.body?.cancel();
			return r.status < 500;
		} catch {
			return false;
		}
	},
	tcp(host, port) {
		return new Promise((resolve) => {
			const timer = setTimeout(() => resolve(false), 3000);
			Bun.connect({
				hostname: host,
				port,
				socket: {
					open(s) {
						clearTimeout(timer);
						s.end();
						resolve(true);
					},
					data() {},
					error() {
						clearTimeout(timer);
						resolve(false);
					},
					connectError() {
						clearTimeout(timer);
						resolve(false);
					},
				},
			}).catch(() => {
				clearTimeout(timer);
				resolve(false);
			});
		});
	},
};

interface Built {
	sha: string | null;
	/** Hash of the source sha, the build inputs and the env, so a changed command or variable builds again. */
	key: string;
	image: string;
}

interface Persisted {
	instances: Record<string, { built?: Built; network?: string; kind?: string; engine?: string | null }>;
}

interface Live {
	state: HostedInstanceState;
	error: string | null;
	sourceSha: string | null;
	/** Bumped by every start, stop and reset: work for an older one stops at its next step. */
	gen: number;
	streams: Set<DockerStream>;
	request: HostedAppRequest | null;
}

export interface AppsOptions {
	docker: Docker;
	/** `<runner data>/hosting`. */
	dir: string;
	logs: AppLogs;
	proxy: HostingProxy | null;
	emitStatus: (status: HostedInstanceStatus) => void;
	probe?: Probe;
	/** The org's quota ledger: a start that would pass the app count is refused. */
	quota?: QuotaLedger;
	/** The org of a session sharing the process: containers are labelled with it. */
	org?: string;
	fetcher?: typeof fetch;
	/** Health check poll interval floor, for tests. */
	pollMs?: number;
	/**
	 * A runner in a container is not on the host's bridges: it joins a project's network to probe its apps, and leaves
	 * it before the network is removed. Absent on a runner that runs on the host.
	 */
	runnerNetwork?: { join(network: string): Promise<void>; leave(network: string): Promise<void> };
	/** Labels for the project networks this runner creates (`yard.runner=<id>`), so a runner's networks can be told apart. */
	networkLabels?: Record<string, string>;
	/** What one app container may use; `DEFAULT_APP_LIMITS` when not set (`RUNNER_APP_MEMORY`, `_CPUS`, `_PIDS`). */
	limits?: AppLimits;
}

export interface AppLimits {
	memory: string;
	cpus: string;
	pids: number;
}

export const DEFAULT_APP_LIMITS: AppLimits = { memory: "2g", cpus: "2", pids: 1024 };

/** What a database image's entrypoint needs as root before it drops to its own user (`chown` of its data, `gosu`). */
const DATABASE_CAPS = ["CHOWN", "SETUID", "SETGID", "DAC_OVERRIDE", "FOWNER"];

/**
 * The isolation flags of an app container: every capability dropped and only what its kind needs added back, and a
 * memory, CPU and process limit. A database gets what its entrypoint needs; a service or a static site nothing, or
 * `NET_BIND_SERVICE` for a port below 1024. An image from a Dockerfile is treated like a database (many images start as
 * root and drop to a user of their own).
 */
export function appIsolationArgs(app: Pick<HostedAppRequest["app"], "kind" | "ports">, limits: AppLimits = DEFAULT_APP_LIMITS): string[] {
	const caps = app.kind === "database" || app.kind === "dockerfile" ? [...DATABASE_CAPS] : [];
	if (app.ports.some((p) => p.port < 1024)) caps.push("NET_BIND_SERVICE");
	return ["--cap-drop", "ALL", ...caps.flatMap((cap) => ["--cap-add", cap]), "--pids-limit", String(limits.pids), "--memory", limits.memory, "--memory-swap", limits.memory, "--cpus", limits.cpus];
}

class Superseded extends Error {}

export class Apps {
	private readonly live = new Map<string, Live>();
	private readonly chains = new Map<string, Promise<unknown>>();
	private persisted: Persisted;
	private readonly stateFile: string;

	constructor(private readonly o: AppsOptions) {
		this.stateFile = join(o.dir, "state.json");
		this.persisted = this.load();
	}

	private load(): Persisted {
		try {
			const raw = JSON.parse(readFileSync(this.stateFile, "utf8")) as Persisted;
			return raw && typeof raw.instances === "object" ? raw : { instances: {} };
		} catch {
			return { instances: {} };
		}
	}

	private save(): void {
		writeFileAtomic(this.stateFile, `${JSON.stringify(this.persisted, null, 2)}\n`, 0o600);
	}

	private entry(id: string): Live {
		let l = this.live.get(id);
		if (!l) {
			l = { state: "stopped", error: null, sourceSha: this.persisted.instances[id]?.built?.sha ?? null, gen: 0, streams: new Set(), request: null };
			this.live.set(id, l);
		}
		return l;
	}

	private set(id: string, state: HostedInstanceState, error: string | null = null): void {
		const l = this.entry(id);
		l.state = state;
		l.error = error;
		this.o.emitStatus({ instanceId: id, state, error, sourceSha: l.sourceSha });
		if (error) this.o.logs.push(id, "system", `error: ${error}`);
	}

	/** Runs one operation per instance at a time; a newer one makes the running one give up first. */
	private serial<T>(id: string, fn: (gen: number) => Promise<T>): Promise<T> {
		const l = this.entry(id);
		const gen = ++l.gen;
		for (const s of l.streams) s.stop();
		const run = (this.chains.get(id) ?? Promise.resolve()).catch(() => {}).then(() => fn(gen));
		this.chains.set(
			id,
			run.catch(() => {}),
		);
		return run;
	}

	private guard(id: string, gen: number): void {
		if (this.entry(id).gen !== gen) throw new Superseded();
	}

	private async docker(id: string, gen: number, args: string[], options?: { env?: Record<string, string>; stdin?: string; timeoutMs?: number }): Promise<string> {
		this.guard(id, gen);
		const r = await this.o.docker.run(args, options);
		if (r.code !== 0) throw new Error(`docker ${args[0]}: ${(r.stderr || r.stdout).trim().split("\n").slice(-3).join(" ").slice(0, 500) || `exit ${r.code}`}`);
		return r.stdout;
	}

	/** Runs a docker command whose output goes to the app's log as `build` lines. */
	private async streamed(id: string, gen: number, args: string[], env?: Record<string, string>, what = "the build"): Promise<void> {
		this.guard(id, gen);
		const l = this.entry(id);
		const s = this.o.docker.stream(args, (line) => this.o.logs.push(id, "build", line), { env });
		l.streams.add(s);
		const code = await s.done;
		l.streams.delete(s);
		this.guard(id, gen);
		if (code !== 0) throw new Error(`${what} failed (exit ${code})`);
	}

	private buildKey(req: HostedAppRequest): string {
		const a = req.app;
		return createHash("sha256")
			.update(JSON.stringify([req.source?.sha ?? null, a.kind, a.workdir, a.setup, a.build, a.baseImage, a.publishDir, a.file, a.ports, Object.entries(req.env).sort()]))
			.digest("hex")
			.slice(0, 24);
	}

	/** `app.start` / `app.restart`. Answers once the work is under way; preflight failures answer `not_on_branch`. */
	async start(req: HostedAppRequest): Promise<HostedInstanceStatus & { rebuilt: boolean }> {
		const id = req.instanceId;
		if (!SAFE_ID.test(id)) throw new RpcError("invalid_params", "an instance id of letters, digits, _ and -");
		if (req.app.kind === "database" && !req.app.engine) throw new RpcError("invalid_params", "a database app needs an engine");
		if (req.app.kind !== "database" && !req.source) throw new RpcError("invalid_params", "this app needs a source");
		// Apps live on their project's network only: never on a box's, never on the host's.
		if (!req.network.startsWith("yard-net-")) throw new RpcError("invalid_params", "an app runs on its project's network (yard-net-…)");
		if (!["service", "static", "dockerfile", "database"].includes(req.app.kind)) throw new RpcError("unsupported", `apps of kind ${req.app.kind} are not supported`);

		if (this.o.quota) {
			try {
				this.o.quota.admit(`app:${id}`, { kind: "app" });
			} catch (err) {
				if (err instanceof QuotaError) throw new RpcError("quota_exceeded", err.message);
				throw err;
			}
		}
		const key = this.buildKey(req);
		const built = this.persisted.instances[id]?.built;
		const reuse = req.app.kind === "database" || (built?.key === key && (await imageExists(this.o.docker, built.image)));
		const l = this.entry(id);
		l.request = req;

		let entries: ReturnType<typeof readTar> | null = null;
		this.o.logs.begin(id, this.secrets(req));
		for (const notice of req.notices) this.o.logs.push(id, "system", notice);
		if (req.source) l.sourceSha = req.source.sha;
		if (!reuse && req.source) {
			// Fetch and check here, so a missing workdir is the answer to this call.
			this.set(id, "fetching");
			this.o.logs.push(id, "system", `fetching source ${req.source.sha.slice(0, 12)}`);
			try {
				entries = readTar(await fetchSource(this.o.dir, req.source, this.o.fetcher));
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				this.set(id, "error", `fetching the source: ${message}`);
				throw err instanceof RpcError ? err : new RpcError("source_unavailable", message);
			}
			const missing = missingPaths(entries, requiredPaths(req.app));
			if (missing.length) {
				this.set(id, "error", `not on this branch: ${missing.join(", ")} missing`);
				throw new RpcError("not_on_branch", `${missing.join(", ")} not found in this source`);
			}
		} else this.set(id, "pending");

		void this.serial(id, async (gen) => {
			try {
				await this.run(req, gen, reuse ? null : entries, key);
			} catch (err) {
				if (err instanceof Superseded) return;
				const message = err instanceof Error ? err.message : String(err);
				log.warn("hosting_app_failed", { instanceId: id, error: message });
				this.o.proxy?.unpublish(id);
				this.set(id, "error", message);
			}
		});
		return { instanceId: id, state: l.state, error: null, sourceSha: l.sourceSha, rebuilt: !reuse };
	}

	private secrets(req: HostedAppRequest): string[] {
		const values = req.secretNames.map((n) => req.env[n]).filter((v): v is string => typeof v === "string");
		if (req.db?.password) values.push(req.db.password);
		return values;
	}

	private async run(req: HostedAppRequest, gen: number, entries: ReturnType<typeof readTar> | null, key: string): Promise<void> {
		const id = req.instanceId;
		const container = hostedNames.container(id);
		const app = req.app;
		let image: string;

		if (entries && req.source) {
			this.set(id, "building");
			image = await this.build(req, gen, entries);
			this.persisted.instances[id] = { ...this.persisted.instances[id], built: { sha: req.source.sha, key, image }, network: req.network, kind: app.kind, engine: app.engine };
			this.save();
			this.cleanSources(id, req.source.sha);
		} else if (app.kind === "database") {
			const engine = DB_ENGINES[app.engine!];
			image = `${engine.image}:${app.version ?? engine.version}`;
			this.persisted.instances[id] = { ...this.persisted.instances[id], network: req.network, kind: app.kind, engine: app.engine };
			this.save();
			if (!(await imageExists(this.o.docker, image))) {
				this.set(id, "building");
				this.o.logs.push(id, "system", `pulling ${image}`);
				await this.streamed(id, gen, ["pull", image]);
			}
		} else {
			image = this.persisted.instances[id]!.built!.image;
			this.o.logs.push(id, "system", "the source has not changed: no build");
		}

		this.set(id, "starting");
		try {
			await ensureNetwork(this.o.docker, req.network, this.o.networkLabels, { onExhausted: async () => void (await this.sweepNetworks()) });
		} catch (err) {
			// Docker's own words ("all predefined address pools…") say nothing to the person starting an app.
			if (err instanceof NetworkPoolExhausted) throw new RpcError("network_pool_exhausted", err.message);
			throw err;
		}
		if (this.o.proxy && req.hosts.length) await this.o.proxy.join(req.network);
		await this.o.runnerNetwork?.join(req.network);
		this.guard(id, gen);
		await this.dependencies(req, gen);
		await removeContainer(this.o.docker, container);
		const { args: envFlags, env } = envArgs(this.containerEnv(req));
		if (req.app.release?.trim() && (app.kind === "service" || app.kind === "dockerfile")) await this.release(req, gen, image, envFlags, env);
		// A mount point is a plain absolute path (no `:options`); a database's volume without one goes to its data directory.
		const volumes = req.volumes.flatMap((v) => ["-v", `${v.volume}:${/^\/[A-Za-z0-9._@+/-]*$/.test(v.path) ? v.path : DB_ENGINES[app.engine ?? "postgres"].dataPath}`]);
		const base = [
			"run", "-d", "--name", container,
			"--network", req.network, "--network-alias", appAlias(app.name, app.repo),
			"--restart", RESTART_POLICY,
			"--label", "yard.hosting=1", "--label", `yard.instance=${id}`, "--label", `yard.app=${app.name}`, "--label", `yard.repo=${app.repo}`, "--label", `yard.container=${app.containerId}`, ...(this.o.org ? ["--label", `yard.org=${this.o.org}`] : []),
			"--security-opt", "no-new-privileges",
			...appIsolationArgs(app, this.o.limits),
			...volumes,
			...envFlags,
		];
		let command: string[] = [];
		if (app.kind === "service") command = ["-w", this.appDir(app.workdir), image, "sh", "-c", app.start ?? "true"];
		else if (app.kind === "static") command = [image, "httpd", "-f", "-v", "-p", String(this.firstPort(req) ?? 8080), "-h", "/srv"];
		else if (app.kind === "dockerfile") command = app.start ? [image, "sh", "-c", app.start] : [image];
		else command = [image];
		this.o.logs.push(id, "system", `starting ${container}`);
		await this.docker(id, gen, [...base, ...command], { env, timeoutMs: 120_000 });
		this.follow(id, gen, container);
		await this.healthy(req, gen, container);
		this.o.proxy?.publish(id, appRoutes(req, container));
		this.set(id, "running");
		this.o.logs.push(id, "system", "running");
	}

	/**
	 * Waits until every app this one depends on runs on this runner (`req.after`). One that fails, stops or is reset
	 * fails this start too, so an app never starts against a database its migration did not reach.
	 */
	private async dependencies(req: HostedAppRequest, gen: number): Promise<void> {
		if (!req.after.length) return;
		const everyMs = Math.max(this.o.pollMs ?? 250, 250);
		const deadline = Date.now() + DEPENDENCY_WAIT_MS;
		let said = false;
		for (;;) {
			this.guard(req.instanceId, gen);
			const waiting: string[] = [];
			for (const dep of req.after) {
				const l = this.live.get(dep.instanceId);
				const state = l?.state ?? "stopped";
				if (state === "running") continue;
				// Not started by this process (a runner restart without a proxy to reconcile): Docker knows.
				if ((!l || l.gen === 0) && state === "stopped" && SAFE_ID.test(dep.instanceId) && (await inspectContainer(this.o.docker, hostedNames.container(dep.instanceId)))?.running) continue;
				if (state === "error" || state === "stopped") throw new Error(`${dep.name} is not running${l?.error ? ` (${l.error})` : ""}: not started`);
				waiting.push(dep.name);
			}
			if (!waiting.length) return;
			if (!said) this.o.logs.push(req.instanceId, "system", `waiting for ${waiting.join(", ")}`);
			said = true;
			if (Date.now() > deadline) throw new Error(`${waiting.join(", ")} did not start within ${Math.round(DEPENDENCY_WAIT_MS / 60_000)} min: not started`);
			await Bun.sleep(everyMs);
		}
	}

	/** Runs `release` once in a container of the app's image on the project network, with the app's env; its output is in the log as build lines. */
	private async release(req: HostedAppRequest, gen: number, image: string, envFlags: string[], env: Record<string, string>): Promise<void> {
		const id = req.instanceId;
		const app = req.app;
		const name = releaseContainer(id);
		await removeContainer(this.o.docker, name);
		this.o.logs.push(id, "system", `release: ${app.release}`);
		const workdir = app.kind === "service" ? ["-w", this.appDir(app.workdir)] : [];
		const args = [
			"run", "--rm", "--name", name,
			"--network", req.network,
			"--label", "yard.hosting=1", "--label", `yard.instance=${id}`, ...(this.o.org ? ["--label", `yard.org=${this.o.org}`] : []),
			"--security-opt", "no-new-privileges",
			...appIsolationArgs(app, this.o.limits),
			...envFlags,
			...workdir,
			image, "sh", "-c", app.release!,
		];
		try {
			await this.streamed(id, gen, args, env, "release");
		} finally {
			// Stopped half way (a newer start, a stop): the container may outlive the client that ran it.
			if (this.entry(id).gen !== gen) await removeContainer(this.o.docker, name);
		}
		this.o.logs.push(id, "system", "release done");
	}

	private appDir(workdir: string | null): string {
		return workdir ? `/app/${workdir.replace(/^\/+|\/+$/g, "")}` : "/app";
	}

	private firstPort(req: HostedAppRequest): number | null {
		return (req.app.ports.find((p) => p.public) ?? req.app.ports[0])?.port ?? null;
	}

	/** The env the app runs with, plus a database's own variables from its credentials. */
	private containerEnv(req: HostedAppRequest): Record<string, string> {
		const env = { ...req.env };
		if (req.app.kind === "database" && req.db) {
			if (req.app.engine === "postgres") Object.assign(env, { POSTGRES_USER: req.db.user, POSTGRES_PASSWORD: req.db.password, POSTGRES_DB: req.db.database });
			if (req.app.engine === "mysql") Object.assign(env, { MYSQL_USER: req.db.user, MYSQL_PASSWORD: req.db.password, MYSQL_DATABASE: req.db.database, MYSQL_ROOT_PASSWORD: req.db.password });
		}
		return env;
	}

	private sourceDir(id: string, sha: string): string {
		return join(this.o.dir, "src", id, sha);
	}

	private cleanSources(id: string, keep: string): void {
		const dir = join(this.o.dir, "src", id);
		if (!existsSync(dir)) return;
		for (const f of readdirSync(dir)) if (f !== keep) rmSync(join(dir, f), { recursive: true, force: true });
	}

	private async build(req: HostedAppRequest, gen: number, entries: ReturnType<typeof readTar>): Promise<string> {
		const id = req.instanceId;
		const app = req.app;
		const sha = req.source!.sha;
		const src = this.sourceDir(id, sha);
		mkdirSync(join(this.o.dir, "src", id), { recursive: true, mode: 0o700 });
		extractTar(entries, src);
		const tag = `yard-img-${id.toLowerCase().replace(/[^a-z0-9-]/g, "-")}:${sha.slice(0, 12).toLowerCase()}`;
		const { args: envFlags, env } = envArgs(req.env);

		if (app.kind === "dockerfile") {
			const context = app.workdir ? join(src, app.workdir) : src;
			const file = join(context, app.file ?? "Dockerfile");
			// The CLI reads these on this machine: neither may be a link out of the source.
			for (const p of [context, file]) if (!existsSync(p) || lstatSync(p).isSymbolicLink()) throw new RpcError("not_on_branch", "the Dockerfile or its directory is missing");
			this.o.logs.push(id, "system", `docker build ${app.file ?? "Dockerfile"}`);
			await this.streamed(id, gen, ["build", "--progress=plain", "-f", file, "-t", tag, "--label", "yard.hosting=1", "--label", `yard.instance=${id}`, context]);
			return tag;
		}

		const builder = `yard-build-${id.replace(/_/g, "-")}`;
		const baseImage = app.baseImage ?? DEFAULT_BASE_IMAGE;
		const commands = [app.setup, app.build].filter((c): c is string => Boolean(c && c.trim()));
		await removeContainer(this.o.docker, builder);
		if (!(await imageExists(this.o.docker, baseImage))) {
			this.o.logs.push(id, "system", `pulling ${baseImage}`);
			await this.streamed(id, gen, ["pull", baseImage]);
		}
		await this.docker(id, gen, ["create", "--name", builder, "--label", "yard.hosting=1", "--security-opt", "no-new-privileges", "-w", this.appDir(app.workdir), ...envFlags, baseImage, "sh", "-c", commands.length ? commands.join(" && ") : "true"], { env });
		try {
			await this.docker(id, gen, ["cp", `${src}/.`, `${builder}:/app`], { timeoutMs: 600_000 });
			if (commands.length) this.o.logs.push(id, "system", commands.join(" && "));
			await this.streamed(id, gen, ["start", "-a", builder]);
			const committed = app.kind === "service" ? tag : `${tag}-build`;
			await this.docker(id, gen, ["commit", builder, committed], { timeoutMs: 600_000 });
			if (app.kind === "service") return tag;
			// static: the publish directory, copied into an image that only serves files.
			const publish = [app.workdir, app.publishDir].filter(Boolean).join("/") || ".";
			const dockerfile = `FROM ${committed} AS build\nFROM ${STATIC_IMAGE}\nCOPY --from=build ${JSON.stringify([`/app/${publish}/`, "/srv/"])}\n`;
			this.o.logs.push(id, "system", `serving ${publish}`);
			await this.docker(id, gen, ["build", "--progress=plain", "-t", tag, "--label", "yard.hosting=1", "--label", `yard.instance=${id}`, "-"], { stdin: dockerfile, timeoutMs: 600_000 });
			await this.o.docker.run(["image", "rm", committed]);
			return tag;
		} finally {
			await removeContainer(this.o.docker, builder);
		}
	}

	/** Follows the container's output into the log, again after each restart, until a newer operation. */
	private follow(id: string, gen: number, container: string): void {
		const l = this.entry(id);
		let since: string | null = null;
		const loop = async () => {
			while (l.gen === gen) {
				const args = ["logs", "-f", ...(since ? ["--since", since] : []), container];
				since = new Date().toISOString();
				const s = this.o.docker.stream(args, (line) => this.o.logs.push(id, "run", line));
				l.streams.add(s);
				await s.done;
				l.streams.delete(s);
				if (l.gen !== gen) return;
				since = new Date().toISOString();
				const info = await inspectContainer(this.o.docker, container);
				if (l.gen !== gen) return;
				if (!info) return;
				if (info.status === "restarting" || info.running) {
					await Bun.sleep(1000);
					continue;
				}
				// Exited for good (the restart policy gave up, or it was stopped from outside).
				this.o.proxy?.unpublish(id);
				if (l.state === "running" || l.state === "starting") this.set(id, "error", `the app exited with code ${info.exitCode ?? "?"}`);
				return;
			}
		};
		void loop().catch((err) => log.warn("hosting_log_follow_failed", { instanceId: id, error: String(err) }));
	}

	/** Waits for the app to answer: HTTP on its health path, else TCP on its first public port; databases by their own client. */
	private async healthy(req: HostedAppRequest, gen: number, container: string): Promise<void> {
		const app = req.app;
		const hc = app.healthcheck;
		const graceMs = (hc?.graceS ?? 120) * 1000;
		const everyMs = Math.max(this.o.pollMs ?? 250, Math.min((hc?.intervalS ?? 5) * 1000, 2000));
		const deadline = Date.now() + graceMs;
		const port = app.kind === "database" ? DB_ENGINES[app.engine!].port : this.firstPort(req);
		const probe = this.o.probe ?? hostProbe;
		for (;;) {
			this.guard(req.instanceId, gen);
			const info = await inspectContainer(this.o.docker, container);
			this.guard(req.instanceId, gen);
			if (!info) throw new Error("the container is gone");
			if (!info.running && info.status !== "restarting" && info.status !== "created") throw new Error(`the app exited with code ${info.exitCode ?? "?"} before it was ready`);
			if (info.running) {
				if (app.kind === "database") {
					if (await this.dbReady(req, container)) return;
				} else if (port === null) return;
				else {
					const ip = info.ips[req.network];
					if (ip) {
						const ok = hc?.path ? await probe.http(`http://${ip}:${port}${hc.path}`) : await probe.tcp(ip, port);
						if (ok) return;
					}
				}
			}
			if (Date.now() > deadline) throw new Error(`the app did not become ready within ${Math.round(graceMs / 1000)} s`);
			await Bun.sleep(everyMs);
		}
	}

	private async dbReady(req: HostedAppRequest, container: string): Promise<boolean> {
		const db = req.db;
		const engine = req.app.engine;
		const argv =
			engine === "postgres"
				? ["pg_isready", "-q", "-U", db?.user ?? "postgres", "-d", db?.database ?? "postgres"]
				: engine === "mysql"
					? ["mysqladmin", "ping", "--silent", "-h", "127.0.0.1", "-u", db?.user ?? "root"]
					: ["redis-cli", "ping"];
		const env: Record<string, string> = engine === "mysql" && db?.password ? { MYSQL_PWD: db.password } : engine === "redis" && db?.password ? { REDISCLI_AUTH: db.password } : {};
		const r = await this.o.docker.run(["exec", ...Object.keys(env).flatMap((k) => ["-e", k]), container, ...argv], { env, timeoutMs: 10_000 });
		return r.code === 0 && (engine !== "redis" || /PONG/.test(r.stdout));
	}

	/** `app.stop`: the container stays (and its volumes). */
	async stop(id: string): Promise<void> {
		if (!SAFE_ID.test(id)) throw new RpcError("invalid_params", "an instance id of letters, digits, _ and -");
		await this.serial(id, async () => {
			this.o.proxy?.unpublish(id);
			await this.o.docker.run(["stop", "-t", "10", hostedNames.container(id)], { timeoutMs: 60_000 });
			this.o.logs.push(id, "system", "stopped");
			this.o.quota?.release(`app:${id}`);
			this.set(id, "stopped");
			// The project's network goes with its last running app, so its subnet is free for another project.
			const network = this.live.get(id)?.request?.network ?? this.persisted.instances[id]?.network;
			if (network) await this.releaseNetwork(network);
		});
	}

	/** Networks an instance of this process is starting or running on: never removed from under it. */
	private busyNetworks(): Set<string> {
		const busy = new Set<string>();
		for (const l of this.live.values()) if (l.request && l.state !== "stopped") busy.add(l.request.network);
		return busy;
	}

	/** Whether any app (or its build) is on a network, from `network inspect`'s containers. */
	private static hasApps(containers: Record<string, { Name?: string }> | null | undefined): boolean {
		return Object.values(containers ?? {}).some((c) => /^yard-(app|build)-/.test(c?.Name ?? ""));
	}

	/** Removes a project network that no app is on any more. Never fails the caller: the sweep tries again later. */
	private async releaseNetwork(network: string): Promise<boolean> {
		if (!network.startsWith("yard-net-") || this.busyNetworks().has(network)) return false;
		const r = await this.o.docker.run(["network", "inspect", network]);
		if (r.code !== 0) return false;
		try {
			const [n] = JSON.parse(r.stdout) as { Containers?: Record<string, { Name?: string }> }[];
			if (Apps.hasApps(n?.Containers)) return false;
			await this.removeNetwork(network);
			log.info("hosting_network_removed", { network });
			return true;
		} catch (err) {
			log.warn("hosting_network_remove_failed", { network, error: err instanceof Error ? err.message : String(err) });
			return false;
		}
	}

	private sweeping: Promise<string[]> | null = null;

	/**
	 * Removes this runner's project networks (`yard-net-*`, labelled `yard.hosting=1` and this runner's `yard.runner`,
	 * and this org's `yard.org` when the process serves several) that no app is on: networks left by stopped apps, a
	 * reset the runner missed while offline, a project removed. Run at start, on the health check, and when no address
	 * is left. Without a runner label it does nothing: whose networks they are could not be told. Answers the removed.
	 */
	sweepNetworks(): Promise<string[]> {
		this.sweeping ??= this.sweep().finally(() => (this.sweeping = null));
		return this.sweeping;
	}

	private async sweep(): Promise<string[]> {
		const runner = this.o.networkLabels?.["yard.runner"];
		if (!runner) return [];
		const ls = await this.o.docker.run(["network", "ls", "-q", "--filter", "label=yard.hosting=1", "--filter", `label=yard.runner=${runner}`]);
		const ids = ls.code === 0 ? ls.stdout.split("\n").map((l) => l.trim()).filter(Boolean) : [];
		if (!ids.length) return [];
		const removed: string[] = [];
		for (const id of ids) {
			// One at a time: a network removed in between makes a joint inspect fail as a whole.
			const r = await this.o.docker.run(["network", "inspect", id]);
			if (r.code !== 0) continue;
			let n: { Name?: string; Labels?: Record<string, string> | null; Containers?: Record<string, { Name?: string }> | null } | undefined;
			try {
				[n] = JSON.parse(r.stdout);
			} catch {
				continue;
			}
			const name = n?.Name ?? "";
			const org = n?.Labels?.["yard.org"];
			// The proxy's own network carries the same labels: only project networks go.
			if (!name.startsWith("yard-net-") || (this.o.org ? org !== this.o.org : org !== undefined)) continue;
			if (Apps.hasApps(n?.Containers)) continue;
			if (await this.releaseNetwork(name)) removed.push(name);
		}
		if (removed.length) log.info("hosting_networks_swept", { removed });
		return removed;
	}

	/** `app.reset`: container, image, log, state, and the volumes named unless the data is kept. */
	async reset(id: string, volumes: string[], keepData: boolean): Promise<void> {
		if (!SAFE_ID.test(id)) throw new RpcError("invalid_params", "an instance id of letters, digits, _ and -");
		await this.serial(id, async () => {
			this.o.proxy?.unpublish(id);
			await removeContainer(this.o.docker, hostedNames.container(id));
			await removeContainer(this.o.docker, `yard-build-${id.replace(/_/g, "-")}`);
			await removeContainer(this.o.docker, releaseContainer(id));
			const image = this.persisted.instances[id]?.built?.image;
			if (image) await this.o.docker.run(["image", "rm", "-f", image]);
			if (!keepData) for (const v of volumes) if (/^[a-z0-9_.-]{1,128}$/.test(v)) await this.o.docker.run(["volume", "rm", "-f", v]);
			rmSync(join(this.o.dir, "src", id), { recursive: true, force: true });
			delete this.persisted.instances[id];
			this.save();
			this.o.logs.clear(id);
			const l = this.entry(id);
			l.sourceSha = null;
			l.request = null;
			this.o.quota?.release(`app:${id}`);
			this.set(id, "stopped");
		});
	}

	/** `app.network.remove`: the proxy leaves it first, or Docker refuses. */
	async removeNetwork(network: string): Promise<void> {
		if (!/^[a-z0-9_.-]{1,64}$/.test(network)) throw new RpcError("invalid_params", "a network name");
		if (this.o.proxy) await this.o.proxy.leave(network);
		await this.o.runnerNetwork?.leave(network);
		const r = await this.o.docker.run(["network", "rm", network]);
		if (r.code !== 0 && !/not found|No such network/i.test(r.stderr)) throw new RpcError("network_in_use", r.stderr.trim().slice(0, 500));
	}

	/** `app.status`: what this process knows, else what Docker says. */
	async status(ids: string[]): Promise<HostedInstanceStatus[]> {
		return Promise.all(
			ids.map(async (id) => {
				const l = this.live.get(id);
				if (l && (l.gen > 0 || l.state !== "stopped")) return { instanceId: id, state: l.state, error: l.error, sourceSha: l.sourceSha };
				const info = SAFE_ID.test(id) ? await inspectContainer(this.o.docker, hostedNames.container(id)) : null;
				const sha = this.persisted.instances[id]?.built?.sha ?? null;
				return { instanceId: id, state: info?.running ? "running" : "stopped", error: null, sourceSha: sha } satisfies HostedInstanceStatus;
			}),
		);
	}

	/** Every instance this runner keeps state for. */
	known(): string[] {
		return Object.keys(this.persisted.instances);
	}

	/** What kind of app an instance is, as far as this runner knows. */
	kindOf(id: string): { kind?: string; engine?: string | null } {
		return this.persisted.instances[id] ?? {};
	}

	/** After a runner restart: routes whose container is not running are taken down, running ones followed again. */
	async reconcile(): Promise<void> {
		if (!this.o.proxy) return;
		for (const fileId of this.o.proxy.published()) {
			// A published port's route goes to the runner itself, not to an app container.
			if (fileId.startsWith(PUBLISHED_PREFIX)) continue;
			const info = await inspectContainer(this.o.docker, `yard-app-${fileId}`);
			if (!info?.running) this.o.proxy.unpublish(fileId);
		}
		for (const id of Object.keys(this.persisted.instances)) {
			const info = await inspectContainer(this.o.docker, hostedNames.container(id));
			if (info?.running) {
				const l = this.entry(id);
				l.state = "running";
				this.follow(id, l.gen, hostedNames.container(id));
			}
		}
	}

	/**
	 * Joins the proxy to the project network of every instance that has routes and is running, unless it is on it
	 * already. Run after the proxy was created, recreated or adopted, after a runner restart, and on the periodic health
	 * check, so routes work again without restarting the apps. A join that fails is returned per network.
	 */
	async rejoin(): Promise<{ failed: { network: string; error: string }[] }> {
		const failed: { network: string; error: string }[] = [];
		const proxy = this.o.proxy;
		if (!proxy) return { failed };
		const known = proxy.networks ? await proxy.networks() : [];
		// Not running: nothing to join (the caller reports the proxy itself).
		if (known === null) return { failed };
		const have = new Set(known);
		const wanted = new Set<string>();
		for (const fileId of proxy.published()) {
			if (fileId.startsWith(PUBLISHED_PREFIX)) continue;
			const info = await inspectContainer(this.o.docker, `yard-app-${fileId}`);
			if (!info?.running) continue;
			for (const network of Object.keys(info.ips)) if (network.startsWith("yard-net-")) wanted.add(network);
		}
		for (const network of wanted) {
			if (have.has(network)) continue;
			try {
				await proxy.join(network);
			} catch (err) {
				failed.push({ network, error: err instanceof Error ? err.message : String(err) });
			}
		}
		return { failed };
	}

	/** Stops following logs (the containers keep running). */
	close(): void {
		for (const l of this.live.values()) {
			l.gen++;
			for (const s of l.streams) s.stop();
		}
	}
}
