/** A stand-in Docker for hosting's tests: answers `docker` commands from a script and records them. */
import type { Docker, DockerResult, DockerStream } from "../hosting/docker.ts";
import { overlaps, parseCidr } from "../net-pool.ts";

/** Answers docker commands from a script and records them. */
export class FakeDocker implements Docker {
	/**
	 * With `networks: true`, networks are kept as a real daemon would: `network create` (with or without `--subnet`),
	 * `ls`, `inspect`, `rm` (refused while a running container is on it), overlaps and Docker's default pools running
	 * out after `defaultPools` networks. Without it, every network exists, as before.
	 */
	constructor(private readonly opts: { networks?: boolean; defaultPools?: number } = {}) {}
	/** Name → subnet, labels, and whether Docker chose the subnet from its default pools. */
	nets = new Map<string, { subnet: string; labels: Record<string, string>; fromDefault: boolean }>();

	/** A network that exists before the runner does anything; `subnet` null takes one of Docker's default pools. */
	addNetwork(name: string, subnet: string | null, labels: Record<string, string> = {}): void {
		const fromDefault = subnet === null;
		this.nets.set(name, { subnet: subnet ?? `172.${17 + [...this.nets.values()].filter((n) => n.fromDefault).length}.0.0/16`, labels, fromDefault });
	}

	removeNetwork(name: string): void {
		this.nets.delete(name);
	}

	subnetOf(name: string): string | null {
		return this.nets.get(name)?.subnet ?? null;
	}

	/** The running containers on a network. */
	attached(network: string): string[] {
		return [...this.running].filter((c) => this.networks.get(c) === network || this.connected.get(c)?.has(network));
	}

	calls: string[][] = [];
	envs: Record<string, string>[] = [];
	running = new Set<string>();
	/** The network each container was started on, for `inspect`. */
	networks = new Map<string, string>();
	/** Networks joined later with `docker network connect`, per container. */
	connected = new Map<string, Set<string>>();
	/** What `docker run` was given, for `inspect`: labels, published ports (`host:port:containerPort`) and mounts. */
	specs = new Map<string, { labels: Record<string, string>; ports: string[]; mounts: { source: string; destination: string }[] }>();
	/** Containers the test planted (not started by `run`): `plant(name, { running, labels, … })`. */
	planted = new Map<string, { running: boolean; labels: Record<string, string>; ports: string[]; mounts: { source: string; destination: string }[] }>();

	/** A container that exists before the runner does anything (a stale proxy, another runner's). */
	plant(name: string, o: { running?: boolean; labels?: Record<string, string>; ports?: string[]; mounts?: { source: string; destination: string }[] } = {}): void {
		this.planted.set(name, { running: o.running ?? true, labels: o.labels ?? {}, ports: o.ports ?? [], mounts: o.mounts ?? [] });
		if (o.running ?? true) this.running.add(name);
	}
	handler: (args: string[]) => DockerResult | null = () => null;
	/** The exit code of a streamed command (a build, a release step); 0 unless a test says otherwise. */
	streamExit: (args: string[]) => number = () => 0;

	async run(args: string[], options: { env?: Record<string, string> } = {}): Promise<DockerResult> {
		this.calls.push(args);
		this.envs.push(options.env ?? {});
		const custom = this.handler(args);
		if (custom) return custom;
		const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
		const [cmd, sub] = args;
		if (cmd === "version") return ok('{"Client":{"Version":"27.0"},"Server":{"Version":"27.0"}}');
		if (cmd === "network" && this.opts.networks) {
			const result = this.network(args);
			if (result) return result;
		}
		if (cmd === "network" && sub === "inspect") return args.includes("--format") ? ok("id") : ok(JSON.stringify([{ IPAM: { Config: [{ Subnet: "172.30.0.0/16", Gateway: "127.0.0.1" }] } }]));
		if (cmd === "container" && sub === "inspect") {
			const name = args[2]!;
			const planted = this.planted.get(name);
			if (!this.running.has(name) && !planted) return { code: 1, stdout: "[]", stderr: `Error: No such container: ${name}` };
			const network = this.networks.get(name) ?? "yard-net-ctr-1";
			const spec = this.specs.get(name) ?? planted ?? { labels: {}, ports: [], mounts: [] };
			const running = this.running.has(name);
			const nets: Record<string, { IPAddress: string }> = running ? { [network]: { IPAddress: "172.30.0.5" } } : {};
			if (running) for (const n of this.connected.get(name) ?? []) nets[n] = { IPAddress: "172.30.0.6" };
			const bindings: Record<string, { HostIp: string; HostPort: string }[]> = {};
			for (const p of spec.ports) {
				const [host, port, container] = [p.slice(0, p.indexOf(":")), ...p.slice(p.indexOf(":") + 1).split(":")];
				bindings[`${container}/tcp`] = [...(bindings[`${container}/tcp`] ?? []), { HostIp: host, HostPort: port! }];
			}
			return ok(JSON.stringify([{ State: { Status: running ? "running" : "exited", Running: running, ExitCode: 0 }, RestartCount: 0, NetworkSettings: { Networks: nets }, Config: { Labels: spec.labels }, Mounts: spec.mounts.map((m) => ({ Source: m.source, Destination: m.destination })), HostConfig: { PortBindings: bindings } }]));
		}
		if (cmd === "run") {
			const name = args[args.indexOf("--name") + 1]!;
			this.running.add(name);
			this.planted.delete(name);
			this.connected.delete(name);
			if (args.includes("--network")) this.networks.set(name, args[args.indexOf("--network") + 1]!);
			const labels: Record<string, string> = {};
			const ports: string[] = [];
			const mounts: { source: string; destination: string }[] = [];
			for (let i = 0; i < args.length - 1; i++) {
				if (args[i] === "--label") labels[args[i + 1]!.slice(0, args[i + 1]!.indexOf("="))] = args[i + 1]!.slice(args[i + 1]!.indexOf("=") + 1);
				if (args[i] === "-p") ports.push(args[i + 1]!);
				if (args[i] === "-v") {
					const [source, destination] = args[i + 1]!.split(":");
					if (source && destination) mounts.push({ source, destination });
				}
			}
			this.specs.set(name, { labels, ports, mounts });
			return ok("container-id\n");
		}
		if (cmd === "network" && sub === "connect") {
			const [network, container] = [args[2]!, args[3]!];
			const set = this.connected.get(container) ?? new Set<string>();
			set.add(network);
			this.connected.set(container, set);
			return ok();
		}
		if (cmd === "rm") {
			const name = args.at(-1)!;
			this.running.delete(name);
			this.planted.delete(name);
			this.specs.delete(name);
			this.connected.delete(name);
			return ok();
		}
		if (cmd === "stop") {
			this.running.delete(args.at(-1)!);
			return ok();
		}
		return ok();
	}

	/** `docker network …` against the kept networks; null: not handled here. */
	private network(args: string[]): DockerResult | null {
		const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
		const fail = (stderr: string) => ({ code: 1, stdout: "", stderr });
		const sub = args[1];
		// Values of flags, and the names that are left.
		const flags: Record<string, string[]> = {};
		const names: string[] = [];
		for (let i = 2; i < args.length; i++) {
			const a = args[i]!;
			// Flags without a value: `ls -q`, `disconnect -f`, `rm -f`.
			if (a === "-q" || (a === "-f" && (sub === "disconnect" || sub === "rm"))) continue;
			if (a.startsWith("-")) {
				(flags[a] ??= []).push(args[i + 1] ?? "");
				i++;
			} else names.push(a);
		}
		if (sub === "ls") {
			const filters = (flags["--filter"] ?? []).map((f) => f.replace(/^label=/, "").split("="));
			return ok(
				[...this.nets.entries()]
					.filter(([, n]) => filters.every(([k, v]) => (v === undefined ? k! in n.labels : n.labels[k!] === v)))
					.map(([name]) => name)
					.join("\n"),
			);
		}
		if (sub === "inspect") {
			const missing = names.find((n) => !this.nets.has(n));
			if (missing) return fail(`Error response from daemon: network ${missing} not found`);
			if (flags["--format"] || flags["-f"]) {
				const format = (flags["--format"] ?? flags["-f"])![0]!;
				if (format.includes("len .Containers")) return ok(String(this.attached(names[0]!).length));
				return ok(names.map((n) => `id-${n}`).join("\n"));
			}
			return ok(JSON.stringify(names.map((name) => {
				const n = this.nets.get(name)!;
				return { Name: name, Id: name, Labels: n.labels, IPAM: { Config: [{ Subnet: n.subnet, Gateway: "127.0.0.1" }] }, Containers: Object.fromEntries(this.attached(name).map((c) => [`cid-${c}`, { Name: c }])) };
			})));
		}
		if (sub === "create") {
			const name = names.at(-1)!;
			if (this.nets.has(name)) return fail(`Error response from daemon: network with name ${name} already exists`);
			const labels: Record<string, string> = {};
			for (const l of flags["--label"] ?? []) labels[l.slice(0, l.indexOf("="))] = l.slice(l.indexOf("=") + 1);
			const subnet = flags["--subnet"]?.[0];
			if (subnet) {
				const want = parseCidr(subnet);
				if (!want) return fail(`invalid subnet ${subnet}`);
				if ([...this.nets.values()].some((n) => overlaps(parseCidr(n.subnet)!, want))) return fail("Error response from daemon: Pool overlaps with other one on this address space");
				this.addNetwork(name, subnet, labels);
			} else {
				if ([...this.nets.values()].filter((n) => n.fromDefault).length >= (this.opts.defaultPools ?? 31)) return fail("Error response from daemon: all predefined address pools have been fully subnetted");
				this.addNetwork(name, null, labels);
			}
			return ok(`id-${name}\n`);
		}
		if (sub === "rm") {
			const name = names[0]!;
			if (!this.nets.has(name)) return fail(`Error response from daemon: network ${name} not found`);
			if (this.attached(name).length) return fail(`Error response from daemon: error while removing network: network ${name} has active endpoints`);
			this.nets.delete(name);
			return ok(name);
		}
		if (sub === "disconnect") {
			const [network, container] = names;
			this.connected.get(container!)?.delete(network!);
			return ok();
		}
		return null;
	}

	stream(args: string[], onLine: (line: string, from: "stdout" | "stderr") => void): DockerStream {
		this.calls.push(args);
		this.envs.push({});
		if (args[0] === "logs") {
			// Follows until stopped, like `docker logs -f`.
			onLine("listening on 3000 with token sk_live_supersecret", "stdout");
			let stop = () => {};
			const done = new Promise<number>((resolve) => {
				stop = () => resolve(0);
			});
			return { stop, done };
		}
		onLine(`step: ${args.join(" ")}`, "stdout");
		return { stop() {}, done: Promise.resolve(this.streamExit(args)) };
	}

	count(pred: (a: string[]) => boolean): number {
		return this.calls.filter(pred).length;
	}
}
