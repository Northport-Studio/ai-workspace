/**
 * The hoster's one way to Docker: the `docker` CLI on this machine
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

/** Docker answers on this machine (`docker version` reaches the daemon). */
export async function dockerAvailable(docker: Docker): Promise<boolean> {
	const r = await docker.run(["version", "--format", "{{json .}}"], { timeoutMs: 10_000 });
	if (r.code !== 0) return false;
	try {
		// The daemon half is missing (or null) when the CLI cannot reach it.
		const parsed = JSON.parse(r.stdout.trim().split("\n")[0] ?? "") as { Server?: { Version?: string } | null };
		return Boolean(parsed.Server?.Version);
	} catch {
		return false;
	}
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
			NetworkSettings?: { Networks?: Record<string, { IPAddress?: string } | null> | null };
			Config?: { Labels?: Record<string, string> | null; Image?: string };
		} | null;
		if (!c) return null;
		const ips: Record<string, string> = {};
		for (const [net, v] of Object.entries(c.NetworkSettings?.Networks ?? {})) if (v?.IPAddress) ips[net] = v.IPAddress;
		return {
			status: c.State?.Status ?? "unknown",
			running: c.State?.Running === true,
			exitCode: typeof c.State?.ExitCode === "number" ? c.State.ExitCode : null,
			restartCount: typeof c.RestartCount === "number" ? c.RestartCount : 0,
			ips,
			labels: c.Config?.Labels ?? {},
			image: c.Config?.Image ?? null,
		};
	} catch {
		return null;
	}
}

export async function imageExists(docker: Docker, image: string): Promise<boolean> {
	return (await docker.run(["image", "inspect", "--format", "{{.Id}}", image], { timeoutMs: 15_000 })).code === 0;
}

/** Creates a bridge network unless it exists. */
export async function ensureNetwork(docker: Docker, name: string): Promise<void> {
	if ((await docker.run(["network", "inspect", "--format", "{{.Id}}", name])).code === 0) return;
	const r = await docker.run(["network", "create", "--driver", "bridge", "--label", "yard.hoster=1", name]);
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

/** Removes a container if there is one (and its anonymous volumes; named ones stay). */
export async function removeContainer(docker: Docker, name: string): Promise<void> {
	await docker.run(["rm", "-f", "-v", name], { timeoutMs: 60_000 });
}
