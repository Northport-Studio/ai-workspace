/**
 * Hosting's one way to Docker: the `docker` CLI on this machine
 * (decision 2). Every argument is its own argv element, never a shell
 * string; commands from an app spec only ever run inside a container as
 * `sh -c <command>`.
 *
 * Values for `-e NAME` (without `=value`) are passed in the CLI's own
 * environment, so secrets never show in the host's process list and are
 * never written to a file. Tests swap the whole thing for a fake.
 *
 * Not verified against a real Docker here (none in the build environment):
 * the JSON shapes read below are the documented `docker inspect` and
 * `docker version --format '{{json .}}'` ones, read defensively.
 */
import { type CreateNetworkOptions, createNetwork } from "../net-pool.ts";

export interface DockerResult {
	code: number;
	stdout: string;
	stderr: string;
}

export interface DockerRunOptions {
	/** Extra variables for the CLI process, read by `-e NAME` arguments. */
	env?: Record<string, string>;
	stdin?: string | Uint8Array;
	timeoutMs?: number;
}

export interface DockerStream {
	stop(): void;
	/** The exit code. */
	done: Promise<number>;
}

export interface Docker {
	run(args: string[], options?: DockerRunOptions): Promise<DockerResult>;
	/** Runs a long command (a build, `logs -f`) and hands over its output line by line. */
	stream(args: string[], onLine: (line: string, from: "stdout" | "stderr") => void, options?: { env?: Record<string, string> }): DockerStream;
}

/** Variables the docker CLI itself reads; an app variable of the same name goes as `-e NAME=value` instead. */
const CLI_ENV = ["PATH", "HOME", "USER", "XDG_RUNTIME_DIR", "TMPDIR", "SSL_CERT_FILE", "SSL_CERT_DIR", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy"];
const cliEnvName = (name: string) => CLI_ENV.includes(name) || name.startsWith("DOCKER_") || name.startsWith("BUILDX_") || name.startsWith("BUILDKIT_");

/** The environment the docker CLI itself needs, for a command the runner starts on its own (a terminal). */
export function dockerCliEnv(): Record<string, string> {
	return baseEnv();
}

function baseEnv(extra: Record<string, string> = {}): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) if (v !== undefined && cliEnvName(k)) env[k] = v;
	for (const [k, v] of Object.entries(extra)) if (!cliEnvName(k)) env[k] = v;
	return env;
}

/**
 * `-e` arguments for an app's environment: `-e NAME` with the value in the CLI's environment, or `-e NAME=value`
 * for the few names the CLI reads itself.
 */
export function envArgs(env: Record<string, string>): { args: string[]; env: Record<string, string> } {
	const args: string[] = [];
	const pass: Record<string, string> = {};
	for (const [name, value] of Object.entries(env)) {
		if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue;
		if (cliEnvName(name)) args.push("-e", `${name}=${value}`);
		else {
			args.push("-e", name);
			pass[name] = value;
		}
	}
	return { args, env: pass };
}

function splitLines(onLine: (line: string) => void) {
	let carry = "";
	const decoder = new TextDecoder();
	return {
		push(chunk: Uint8Array) {
			const parts = (carry + decoder.decode(chunk, { stream: true })).split(/\r?\n|\r/);
			carry = parts.pop() ?? "";
			for (const p of parts) onLine(p);
		},
		end() {
			if (carry) onLine(carry);
			carry = "";
		},
	};
}

async function pump(stream: ReadableStream<Uint8Array> | null | undefined, onLine: (line: string) => void) {
	if (!stream) return;
	const lines = splitLines(onLine);
	for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) lines.push(chunk);
	lines.end();
}

/** The real thing. `bin` is for tests that point at a stand-in script. */
export function dockerCli(bin = "docker"): Docker {
	return {
		async run(args, options = {}) {
			let proc: ReturnType<typeof Bun.spawn>;
			try {
				proc = Bun.spawn([bin, ...args], { stdout: "pipe", stderr: "pipe", stdin: options.stdin !== undefined ? "pipe" : "ignore", env: baseEnv(options.env) });
			} catch (err) {
				// No docker on PATH: an ordinary failure, not a crash.
				return { code: 127, stdout: "", stderr: err instanceof Error ? err.message : String(err) };
			}
			if (options.stdin !== undefined && proc.stdin && typeof proc.stdin !== "number") {
				proc.stdin.write(options.stdin);
				await proc.stdin.end();
			}
			const timer = options.timeoutMs ? setTimeout(() => proc.kill(), options.timeoutMs) : null;
			const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout as ReadableStream).text(), new Response(proc.stderr as ReadableStream).text(), proc.exited]);
			if (timer) clearTimeout(timer);
			return { code: timer && proc.signalCode ? 124 : code, stdout, stderr };
		},
		stream(args, onLine, options = {}) {
			let proc: ReturnType<typeof Bun.spawn>;
			try {
				proc = Bun.spawn([bin, ...args], { stdout: "pipe", stderr: "pipe", stdin: "ignore", env: baseEnv(options.env) });
			} catch (err) {
				onLine(err instanceof Error ? err.message : String(err), "stderr");
				return { stop() {}, done: Promise.resolve(127) };
			}
			const done = Promise.all([pump(proc.stdout as ReadableStream<Uint8Array>, (l) => onLine(l, "stdout")), pump(proc.stderr as ReadableStream<Uint8Array>, (l) => onLine(l, "stderr")), proc.exited]).then(([, , code]) => code);
			return { stop: () => proc.kill(), done };
		},
	};
}

/** Whether Docker answers on this machine, and why not when it does not. */
export interface DockerProbe {
	ok: boolean;
	reason: string | null;
}

/** The last lines of what the CLI printed, as one line. */
const lastLines = (text: string) => text.trim().split("\n").slice(-2).join(" ").replace(/\s+/g, " ").slice(0, 300);

/** Docker answers on this machine (`docker version` reaches the daemon), or why it does not. */
export async function dockerAvailable(docker: Docker): Promise<DockerProbe> {
	const r = await docker.run(["version", "--format", "{{json .}}"], { timeoutMs: 20_000 });
	if (r.code === 127) return { ok: false, reason: "docker is not on PATH" };
	if (r.code === 124) return { ok: false, reason: "docker version timed out after 20 s (the daemon does not answer)" };
	try {
		// The daemon half is missing (or null) when the CLI cannot reach it.
		const parsed = JSON.parse(r.stdout.trim().split("\n")[0] ?? "") as { Server?: { Version?: string } | null };
		if (r.code === 0 && parsed.Server?.Version) return { ok: true, reason: null };
	} catch {
		// Not JSON: stderr says why below.
	}
	const said = lastLines(r.stderr);
	if (/permission denied/i.test(said)) return { ok: false, reason: `no permission to use the Docker socket: ${said}` };
	if (/cannot connect to the docker daemon|is the docker daemon running/i.test(said)) return { ok: false, reason: `the Docker daemon is not running or not reachable: ${said}` };
	return { ok: false, reason: said || `docker version answered without a daemon (exit ${r.code})` };
}

export interface ContainerInfo {
	status: string;
	running: boolean;
	exitCode: number | null;
	restartCount: number;
	/** IP per network name. */
	ips: Record<string, string>;
	labels: Record<string, string>;
	image: string | null;
	/** Every network the container is on, with its address there and the network's gateway (the host's side of the bridge). */
	networks: { name: string; ip: string | null; gateway: string | null }[];
	/** Bind mounts and volumes: where each is in the container and, for a bind, on the host. */
	mounts: { type: string; source: string; destination: string; rw: boolean }[];
	/** Host ports the container publishes. */
	ports: { host: string; port: number }[];
	/** The host addresses published for container ports (`docker inspect`), `host` as Docker prints it. */
	published: { host: string; port: number; containerPort: number }[];
}

/** `docker container inspect`, or null when there is no such container. */
export async function inspectContainer(docker: Docker, name: string): Promise<ContainerInfo | null> {
	const r = await docker.run(["container", "inspect", name], { timeoutMs: 15_000 });
	if (r.code !== 0) return null;
	try {
		const raw = JSON.parse(r.stdout) as unknown;
		const c = (Array.isArray(raw) ? raw[0] : raw) as {
			State?: { Status?: string; Running?: boolean; ExitCode?: number };
			RestartCount?: number;
			NetworkSettings?: { Networks?: Record<string, { IPAddress?: string; Gateway?: string } | null> | null; Ports?: Record<string, { HostIp?: string; HostPort?: string }[] | null> | null };
			Mounts?: { Type?: string; Source?: string; Destination?: string; RW?: boolean }[] | null;
			Config?: { Labels?: Record<string, string> | null; Image?: string };
			HostConfig?: { PortBindings?: Record<string, { HostIp?: string; HostPort?: string }[] | null> | null };
		} | null;
		if (!c) return null;
		const ips: Record<string, string> = {};
		const networks: ContainerInfo["networks"] = [];
		for (const [net, v] of Object.entries(c.NetworkSettings?.Networks ?? {})) {
			if (v?.IPAddress) ips[net] = v.IPAddress;
			networks.push({ name: net, ip: v?.IPAddress || null, gateway: v?.Gateway || null });
		}
		const ports: ContainerInfo["ports"] = [];
		for (const bound of Object.values(c.NetworkSettings?.Ports ?? {})) for (const b of bound ?? []) if (b.HostPort) ports.push({ host: b.HostIp || "0.0.0.0", port: Number(b.HostPort) });
		const published: ContainerInfo["published"] = [];
		for (const [key, bindings] of Object.entries(c.HostConfig?.PortBindings ?? c.NetworkSettings?.Ports ?? {})) {
			const containerPort = Number(key.split("/")[0]);
			for (const b of bindings ?? []) {
				const port = Number(b.HostPort);
				if (Number.isInteger(port) && port > 0) published.push({ host: b.HostIp || "0.0.0.0", port, containerPort });
			}
		}
		return {
			status: c.State?.Status ?? "unknown",
			running: c.State?.Running === true,
			exitCode: typeof c.State?.ExitCode === "number" ? c.State.ExitCode : null,
			restartCount: typeof c.RestartCount === "number" ? c.RestartCount : 0,
			ips,
			labels: c.Config?.Labels ?? {},
			image: c.Config?.Image ?? null,
			networks,
			mounts: (c.Mounts ?? []).map((m) => ({ type: m.Type ?? "", source: m.Source ?? "", destination: m.Destination ?? "", rw: m.RW !== false })),
			ports,
			published,
		};
	} catch {
		return null;
	}
}

export async function imageExists(docker: Docker, image: string): Promise<boolean> {
	return (await docker.run(["image", "inspect", "--format", "{{.Id}}", image], { timeoutMs: 15_000 })).code === 0;
}

/**
 * Creates a bridge network unless it exists, with a subnet of the runner's pool (`net-pool.ts`). A network that
 * exists is used as it is, whatever its subnet. No address left: `NetworkPoolExhausted`, after `onExhausted` had one
 * chance to free some.
 */
export async function ensureNetwork(docker: Docker, name: string, labels: Record<string, string> = {}, options: CreateNetworkOptions = {}): Promise<void> {
	if ((await docker.run(["network", "inspect", "--format", "{{.Id}}", name])).code === 0) return;
	const extra = Object.entries(labels).flatMap(([k, v]) => ["--label", `${k}=${v}`]);
	const r = await createNetwork((args) => docker.run(args), name, ["--driver", "bridge", "--label", "yard.hosting=1", ...extra], options);
	// Another start may have created it in between.
	if (r.code !== 0 && !/already exists/i.test(r.stderr)) throw new Error(`docker network create ${name}: ${r.stderr.trim()}`);
}

/** The network's gateway address: the host's side of the bridge. */
export async function networkGateway(docker: Docker, name: string): Promise<string | null> {
	const r = await docker.run(["network", "inspect", name]);
	if (r.code !== 0) return null;
	try {
		const raw = JSON.parse(r.stdout) as unknown;
		const n = (Array.isArray(raw) ? raw[0] : raw) as { IPAM?: { Config?: { Gateway?: string }[] | null } } | null;
		return n?.IPAM?.Config?.find((c) => c.Gateway && !c.Gateway.includes(":"))?.Gateway ?? null;
	} catch {
		return null;
	}
}

/** A container's name and the host addresses it publishes, from one line of `docker ps --format '{{.Names}}\t{{.Ports}}'`. */
export interface PublishedPorts {
	name: string;
	/** `host` is the bind address as Docker prints it (`0.0.0.0`, `::`, `127.0.0.1`). */
	ports: { host: string; port: number }[];
}

/**
 * Reads `docker ps --format '{{.Names}}\t{{.Ports}}'`. A published port reads `0.0.0.0:443->443/tcp`, `:::443->443/tcp`
 * or `[::]:443->443/tcp`, a range `0.0.0.0:8000-8002->8000-8002/tcp`; a port that is only exposed (`8080/tcp`) has no
 * `->` and is skipped. Not checked against a real Docker here (none in the build environment): these are the forms
 * the CLI documents.
 */
export function parsePublishedPorts(stdout: string): PublishedPorts[] {
	const out: PublishedPorts[] = [];
	for (const line of stdout.split("\n")) {
		const [name, ports = ""] = line.split("\t");
		if (!name?.trim()) continue;
		const found: PublishedPorts["ports"] = [];
		for (const part of ports.split(",")) {
			const m = /^\s*(.*):(\d+)(?:-(\d+))?->/.exec(part);
			if (!m) continue;
			const host = m[1]!.replace(/^\[|\]$/g, "") || "0.0.0.0";
			const from = Number(m[2]);
			const to = m[3] ? Number(m[3]) : from;
			for (let port = from; port <= to && port - from < 1024; port++) found.push({ host, port });
		}
		out.push({ name: name.trim(), ports: found });
	}
	return out;
}

const anyAddress = (host: string) => host === "0.0.0.0" || host === "::" || host === "";

/** The running container (other than `except`) that already publishes `host:port` on this machine, or null. */
export async function portHolder(docker: Docker, host: string, port: number, except: string): Promise<string | null> {
	const r = await docker.run(["ps", "--format", "{{.Names}}\t{{.Ports}}"], { timeoutMs: 15_000 });
	if (r.code !== 0) return null;
	const wanted = host.replace(/^\[|\]$/g, "");
	for (const c of parsePublishedPorts(r.stdout)) {
		if (c.name === except) continue;
		if (c.ports.some((p) => p.port === port && (anyAddress(p.host) || anyAddress(wanted) || p.host === wanted))) return c.name;
	}
	return null;
}

export interface PortOwner {
	/** A Docker container that publishes the port, a process of the host that listens on it, or something we could not name. */
	kind: "container" | "process" | "unknown";
	name: string;
}

/** Reads `ss -ltnpH`: the process that listens on `port` (`users:(("nginx",pid=812,fd=6))`), or null. Local addresses such as `0.0.0.0:443`, `*:443`, `[::]:443`. */
export function parseSs(stdout: string, port: number, host = "0.0.0.0"): string | null {
	const wanted = host.replace(/^\[|\]$/g, "");
	for (const line of stdout.split("\n")) {
		const cols = line.trim().split(/\s+/);
		const local = cols.find((c) => /:\d+$/.test(c));
		if (!local || Number(local.slice(local.lastIndexOf(":") + 1)) !== port) continue;
		const addr = local.slice(0, local.lastIndexOf(":")).replace(/^\[|\]$/g, "");
		const any = anyAddress(addr) || addr === "*";
		if (!(any || anyAddress(wanted) || addr === wanted)) continue;
		const m = /users:\(\("([^"]+)"/.exec(line);
		return m ? m[1]! : "unknown process";
	}
	return null;
}

/** Names a process of this machine that listens on `host:port`, from `ss`. Null when nothing does, or `ss` is not there. */
export async function hostProcessOn(host: string, port: number): Promise<string | null> {
	try {
		const proc = Bun.spawn(["ss", "-ltnpH"], { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
		const out = await new Response(proc.stdout).text();
		if ((await proc.exited) !== 0) return null;
		return parseSs(out, port, host);
	} catch {
		return null;
	}
}

/** Who holds `host:port`: a container (`docker ps`) first, then a process of the host (`ss`, or `lookup`). */
export async function portOwner(docker: Docker, host: string, port: number, except: string, lookup: (host: string, port: number) => Promise<string | null> = hostProcessOn): Promise<PortOwner | null> {
	const container = await portHolder(docker, host, port, except);
	if (container) return { kind: "container", name: container };
	const proc = await lookup(host, port);
	if (!proc) return null;
	// `docker-proxy` is Docker's own listener for a published port: a container we could not name from `docker ps`.
	return { kind: proc === "docker-proxy" || proc === "unknown process" ? "unknown" : "process", name: proc };
}

/** What to do about a taken port, said the same way by the runner and its doctor. */
export const portTakenMessage = (port: number, holder: string, suggestion: string | null = null) =>
	`port ${port} is taken by ${holder}: set another listen address in the runner's Hosting settings in Yard (${suggestion ? `the next free one is ${suggestion}` : "each runner on one server needs its own port"}), or RUNNER_HOSTING_LISTEN on the machine and restart the runner`;

/** A container's name (without the leading `/`), or null when Docker does not know it. */
export async function containerName(docker: Docker, id: string): Promise<string | null> {
	const r = await docker.run(["container", "inspect", "--format", "{{.Name}}", id], { timeoutMs: 15_000 });
	const name = r.code === 0 ? r.stdout.trim().split("\n")[0]!.replace(/^\//, "") : "";
	return /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(name) ? name : null;
}

/** The names of the networks a container is on (empty when it does not exist). */
export async function containerNetworks(docker: Docker, name: string): Promise<string[]> {
	return Object.keys((await inspectContainer(docker, name))?.ips ?? {});
}

/** Connects a container to a network; already connected is fine. */
export async function connectNetwork(docker: Docker, network: string, container: string): Promise<void> {
	const r = await docker.run(["network", "connect", network, container], { timeoutMs: 30_000 });
	if (r.code !== 0 && !/already exists|already attached|endpoint with name/i.test(r.stderr)) throw new Error(`connecting ${container} to ${network}: ${r.stderr.trim()}`);
}

/** Removes a container if there is one (and its anonymous volumes; named ones stay). */
export async function removeContainer(docker: Docker, name: string): Promise<void> {
	await docker.run(["rm", "-f", "-v", name], { timeoutMs: 60_000 });
}
