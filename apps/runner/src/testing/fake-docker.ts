/** A stand-in Docker for hosting's tests: answers `docker` commands from a script and records them. */
import type { Docker, DockerResult, DockerStream } from "../hosting/docker.ts";

/** Answers docker commands from a script and records them. */
export class FakeDocker implements Docker {
	calls: string[][] = [];
	envs: Record<string, string>[] = [];
	running = new Set<string>();
	/** The network each container was started on, for `inspect`. */
	networks = new Map<string, string>();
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
			if (!this.running.has(name)) return { code: 1, stdout: "[]", stderr: `Error: No such container: ${name}` };
			const network = this.networks.get(name) ?? "yard-net-ctr-1";
			return ok(JSON.stringify([{ State: { Status: "running", Running: true, ExitCode: 0 }, RestartCount: 0, NetworkSettings: { Networks: { [network]: { IPAddress: "172.30.0.5" } } }, Config: { Labels: {} } }]));
		}
		if (cmd === "run") {
			const name = args[args.indexOf("--name") + 1]!;
			this.running.add(name);
			if (args.includes("--network")) this.networks.set(name, args[args.indexOf("--network") + 1]!);
			return ok("container-id\n");
		}
		if (cmd === "rm") {
			this.running.delete(args.at(-1)!);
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
