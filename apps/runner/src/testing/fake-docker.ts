/** A stand-in Docker for hosting's tests: answers `docker` commands from a script and records them. */
import type { Docker, DockerResult, DockerStream } from "../hosting/docker.ts";

/** Answers docker commands from a script and records them. */
export class FakeDocker implements Docker {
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
	/**
	 * Off by default: every network "exists". On, networks are tracked: `network create` makes one, with its
	 * `--subnet` or, while `poolFull` is off, one of Docker's own; `network rm` removes it.
	 */
	trackNetworks = false;
	/** Docker's default address pools are used up: `network create` without `--subnet` fails as the daemon does. */
	poolFull = false;
	/** Tracked networks and their subnets. */
	nets = new Map<string, { subnet: string; labels: Record<string, string> }>();
	private nextDefault = 17;

	async run(args: string[], options: { env?: Record<string, string> } = {}): Promise<DockerResult> {
		this.calls.push(args);
		this.envs.push(options.env ?? {});
		const custom = this.handler(args);
		if (custom) return custom;
		const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
		const [cmd, sub] = args;
		if (cmd === "version") return ok('{"Client":{"Version":"27.0"},"Server":{"Version":"27.0"}}');
		if (cmd === "network" && this.trackNetworks) {
			const tracked = this.trackedNetwork(args);
			if (tracked) return tracked;
		}
		if (cmd === "network" && sub === "inspect") return args.includes("--format") ? ok("id") : ok(JSON.stringify([{ IPAM: { Config: [{ Subnet: "172.30.0.0/16", Gateway: "127.0.0.1" }] } }]));
		if (cmd === "ps" && this.trackNetworks && args.some((a) => a.startsWith("network="))) {
			const network = args.find((a) => a.startsWith("network="))!.slice("network=".length);
			const names = new Set([...this.specs.keys(), ...this.planted.keys(), ...this.running]);
			return ok([...names].filter((n) => this.networks.get(n) === network || this.connected.get(n)?.has(network)).join("\n"));
		}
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
		if (cmd === "network" && sub === "disconnect") {
			this.connected.get(args.at(-1)!)?.delete(args.at(-2)!);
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

	private trackedNetwork(args: string[]): DockerResult | null {
		const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
		const sub = args[1];
		if (sub === "inspect" && args.includes("--format") && args[args.indexOf("--format") + 1] === "{{.Id}}") {
			const name = args.at(-1)!;
			return this.nets.has(name) ? ok("id") : { code: 1, stdout: "", stderr: `Error response from daemon: network ${name} not found` };
		}
		if (sub === "inspect" && args.includes("--format")) {
			const names = args.slice(args.indexOf("--format") + 2);
			return ok(names.map((n) => `${this.nets.get(n)?.subnet ?? ""} `).join("\n"));
		}
		if (sub === "ls" && args.includes("-q")) return ok([...this.nets.keys()].join("\n"));
		if (sub === "ls") {
			const filters = args.filter((_, i) => args[i - 1] === "--filter");
			const lines = [...this.nets.entries()]
				.filter(([name, n]) => filters.every((f) => (f.startsWith("name=") ? name.includes(f.slice(5)) : f.startsWith("label=") ? `${f.slice(6).split("=")[0]}=${n.labels[f.slice(6).split("=")[0]!]}` === f.slice(6) : true)))
				.map(([name, n]) => `${name}\t${Object.entries(n.labels).map(([k, v]) => `${k}=${v}`).join(",")}`);
			return ok(lines.join("\n"));
		}
		if (sub === "create") {
			const name = args.at(-1)!;
			if (this.nets.has(name)) return { code: 1, stdout: "", stderr: `Error response from daemon: network with name ${name} already exists` };
			const labels: Record<string, string> = {};
			for (let i = 0; i < args.length - 1; i++) if (args[i] === "--label") labels[args[i + 1]!.split("=")[0]!] = args[i + 1]!.slice(args[i + 1]!.indexOf("=") + 1);
			const subnet = args.includes("--subnet") ? args[args.indexOf("--subnet") + 1]! : null;
			if (subnet) {
				if ([...this.nets.values()].some((n) => n.subnet === subnet)) return { code: 1, stdout: "", stderr: "Error response from daemon: invalid pool request: Pool overlaps with other one on this address space" };
				this.nets.set(name, { subnet, labels });
				return ok("net-id\n");
			}
			if (this.poolFull) return { code: 1, stdout: "", stderr: "Error response from daemon: all predefined address pools have been fully subnetted" };
			this.nets.set(name, { subnet: `172.${this.nextDefault++}.0.0/16`, labels });
			return ok("net-id\n");
		}
		if (sub === "rm") {
			const name = args.at(-1)!;
			if (!this.nets.delete(name)) return { code: 1, stdout: "", stderr: `Error response from daemon: network ${name} not found` };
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
		return { stop() {}, done: Promise.resolve(0) };
	}

	count(pred: (a: string[]) => boolean): number {
		return this.calls.filter(pred).length;
	}
}
