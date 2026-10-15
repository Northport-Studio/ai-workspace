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

	async run(args: string[], options: { env?: Record<string, string> } = {}): Promise<DockerResult> {
		this.calls.push(args);
		this.envs.push(options.env ?? {});
		const custom = this.handler(args);
		if (custom) return custom;
		const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
		const [cmd, sub] = args;
		if (cmd === "version") return ok('{"Client":{"Version":"27.0"},"Server":{"Version":"27.0"}}');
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
