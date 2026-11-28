import { describe, expect, test } from "bun:test";
import { applyProposal, StaleProposalError } from "./doctor-apply.ts";
import { type DoctorEnv, runDoctor } from "./doctor.ts";
import type { Docker, DockerResult } from "./docker.ts";
import { FakeDocker } from "../testing/fake-docker.ts";

const okRoute = { addresses: ["203.0.113.7"], response: { status: 200, body: '{"yard":"runner"}' } };
const badRoute = { addresses: ["203.0.113.7"], response: { status: 502, body: "Bad Gateway" } };

interface Container {
	name: string;
	ports?: string;
	labels?: Record<string, string>;
	networks?: Record<string, { ip: string; gateway: string }>;
	mounts?: { Source: string; Destination: string }[];
	image?: string;
}

/** A Docker that answers `ps`, `container inspect`, `version` and `exec` from a table, and records every call. */
function fakeDocker(containers: Container[], opts: { down?: boolean; execOk?: (target: string) => boolean } = {}) {
	const calls: string[][] = [];
	const docker: Docker = {
		async run(args): Promise<DockerResult> {
			calls.push(args);
			if (opts.down) return { code: 127, stdout: "", stderr: "docker is not installed" };
			const [cmd] = args;
			if (cmd === "version") return { code: 0, stdout: JSON.stringify({ Server: { Version: "27.0" } }), stderr: "" };
			if (cmd === "ps") return { code: 0, stdout: containers.map((c) => `${c.name}\t${c.ports ?? ""}`).join("\n"), stderr: "" };
			if (cmd === "container" && args[1] === "inspect") {
				const c = containers.find((x) => x.name === args[2] || x.name.startsWith(args[2]!));
				if (!c) return { code: 1, stdout: "", stderr: "no such container" };
				const nets = Object.fromEntries(Object.entries(c.networks ?? {}).map(([n, v]) => [n, { IPAddress: v.ip, Gateway: v.gateway }]));
				return { code: 0, stdout: JSON.stringify([{ State: { Status: "running", Running: true, ExitCode: 0 }, Config: { Labels: c.labels ?? {}, Image: c.image ?? "img" }, NetworkSettings: { Networks: nets }, Mounts: (c.mounts ?? []).map((m) => ({ Type: "bind", ...m, RW: true })) }]), stderr: "" };
			}
			if (cmd === "exec") return { code: (opts.execOk ?? (() => true))(args.at(-1)!) ? 0 : 1, stdout: "", stderr: "" };
			return { code: 1, stdout: "", stderr: `unexpected ${args.join(" ")}` };
		},
		stream: () => ({ stop() {}, done: Promise.resolve(0) }),
	};
	return { docker, calls };
}

function envOf(docker: Docker, over: Omit<Partial<DoctorEnv>, "hosting"> & { hosting?: Partial<ReturnType<DoctorEnv["hosting"]>> } = {}): DoctorEnv {
	const { hosting, ...rest } = over;
	return {
		docker,
		dockerProbe: async () => {
			const r = await docker.run(["version", "--format", "{{json .}}"]);
			return r.code === 0 ? { ok: true, reason: null } : { ok: false, reason: "docker is not on PATH" };
		},
		inContainer: () => null,
		hostProcess: async () => null,
		canWrite: () => true,
		firewall: async () => ({ status: "skipped", reason: "the firewall cannot be checked without root." }),
		probe: async () => okRoute,
		hosting: () => ({ enabled: true, domain: "apps.example.com", tls: "off", listen: "127.0.0.1:8443", listenFrom: "default" as const, ownProxy: "yard-proxy", ...hosting }),
		...rest,
	};
}

const coolifyProxy: Container = {
	name: "coolify-proxy",
	ports: "0.0.0.0:80->80/tcp, 0.0.0.0:443->443/tcp",
	labels: { "coolify.managed": "true" },
	image: "traefik:v3",
	networks: { coolify: { ip: "10.0.5.2", gateway: "10.0.5.1" } },
	mounts: [{ Source: "/data/coolify/proxy/dynamic", Destination: "/traefik/dynamic" }],
};

describe("hosting doctor: mode", () => {
	test("c: coolify-proxy on the coolify network, upstream is that network's gateway", async () => {
		const { docker } = fakeDocker([coolifyProxy]);
		const { report } = await runDoctor(envOf(docker, { probe: async () => badRoute }));
		expect(report.mode).toBe("coolify");
		expect(report.modeSummary).toContain("runner runs directly on the host");
		expect(report.modeSummary).toContain("coolify-proxy");
		const p = report.proposal!;
		expect(p.changes.find((c) => c.kind === "listen")).toMatchObject({ before: "127.0.0.1:8443", after: "10.0.5.1:8443" });
		expect(p.unifiedDiff).toContain("10.0.5.1:8443");
		expect(p.unifiedDiff).not.toContain("172.17.0.1");
		expect(p.manual.join("\n")).not.toContain("172.17.0.1");
		expect(report.route).toMatchObject({ ok: false, cause: "upstream" });
		expect(report.route!.message).toContain("proxy coolify-proxy is on network coolify");
		expect(report.checks.find((c) => c.id === "reachability")?.status).toBe("fail");
	});

	test("b: a plain container proxy while the runner is in a container sharing a network", async () => {
		const edge: Container = { name: "caddy", ports: "0.0.0.0:443->443/tcp", image: "caddy:2", networks: { app: { ip: "172.20.0.2", gateway: "172.20.0.1" } } };
		const runner: Container = { name: "runnerabc", networks: { app: { ip: "172.20.0.5", gateway: "172.20.0.1" } } };
		const { docker } = fakeDocker([edge, runner]);
		const { report } = await runDoctor(envOf(docker, { inContainer: () => ({ id: "runnerabc" }), hosting: { listen: "0.0.0.0:8443" } }));
		expect(report.mode).toBe("container");
		expect(report.checks.find((c) => c.id === "reachability")?.status).toBe("ok");
		expect(report.proposal).toBeNull();
	});

	test("d: nginx on the host with the runner on 127.0.0.1:8443 is ok and proposes nothing", async () => {
		const { docker } = fakeDocker([]);
		const { report } = await runDoctor(envOf(docker, { hostProcess: async (_h, p) => (p === 443 ? "nginx" : null) }));
		expect(report.mode).toBe("host-proxy");
		expect(report.modeSummary).toBe("runner runs directly on the host; proxy is nginx on 443");
		expect(report.proposal).toBeNull();
		expect(report.checks.filter((c) => c.status === "fail")).toEqual([]);
		expect(JSON.stringify(report)).not.toMatch(/172\.17|bridge|compose/i);
	});

	test("d: a Caddy container with the runner on the host", async () => {
		const caddy: Container = { name: "caddy", ports: "0.0.0.0:443->443/tcp", image: "caddy:2", networks: { bridge: { ip: "172.17.0.2", gateway: "172.17.0.1" } }, mounts: [{ Source: "/srv/caddy", Destination: "/etc/caddy" }] };
		const { docker } = fakeDocker([caddy]);
		const { report } = await runDoctor(envOf(docker, { probe: async () => badRoute }));
		expect(report.mode).toBe("host-proxy");
		expect(report.proposal?.changes[0]).toMatchObject({ kind: "listen", after: "172.17.0.1:8443" });
		expect(JSON.stringify(report.proposal)).not.toContain("Coolify");
	});

	test("e: nothing on 80/443 is standalone and needs no proxy setup", async () => {
		const { docker } = fakeDocker([]);
		const { report } = await runDoctor(envOf(docker, { hosting: { listen: "0.0.0.0:443" } }));
		expect(report.mode).toBe("standalone");
		expect(report.modeSummary).toContain("no proxy setup is needed");
		expect(report.proposal).toBeNull();
	});

	test("a: nothing on 80/443 but a private listen address is the runner directly on the host", async () => {
		const { docker } = fakeDocker([]);
		const { report } = await runDoctor(envOf(docker));
		expect(report.mode).toBe("host-direct");
	});

	test("a proxy on 127.0.0.1 listener while the proxy host network is shared is ok", async () => {
		const hostNet: Container = { name: "traefik", ports: "", networks: { host: { ip: "", gateway: "" } } };
		const { docker } = fakeDocker([{ ...hostNet, ports: "0.0.0.0:443->443/tcp" }]);
		const { report } = await runDoctor(envOf(docker));
		expect(report.checks.find((c) => c.id === "reachability")?.status).toBe("ok");
	});
});

describe("hosting doctor: no Docker", () => {
	test("still runs: mode from ss, container checks skipped with a reason, no Coolify guidance", async () => {
		const { docker } = fakeDocker([], { down: true });
		const { report } = await runDoctor(envOf(docker, { hostProcess: async (_h, p) => (p === 443 ? "docker-proxy" : null) }));
		expect(report.mode).toBe("host-proxy");
		const skipped = report.checks.filter((c) => c.status === "skipped");
		expect(skipped.length).toBeGreaterThan(0);
		for (const s of skipped) expect(s.reason).toBeTruthy();
		expect(report.skipped.length).toBe(skipped.length);
		expect(JSON.stringify(report)).not.toMatch(/coolify/i);
		expect(() => JSON.stringify(report)).not.toThrow();
	});
});

describe("hosting doctor: read only and apply", () => {
	test("only ps, inspect, network ls and inspect, version and exec wget|curl are run; nothing is written", async () => {
		const { docker, calls } = fakeDocker([coolifyProxy]);
		await runDoctor(envOf(docker, { probe: async () => badRoute }));
		const allowed = (a: string[]) => a[0] === "ps" || a[0] === "version" || (a[0] === "container" && a[1] === "inspect") || (a[0] === "network" && (a[1] === "inspect" || a[1] === "ls")) || (a[0] === "exec" && ["wget", "curl"].includes(a[2]!));
		expect(calls.length).toBeGreaterThan(0);
		for (const c of calls) expect(allowed(c)).toBe(true);
		const src = await Bun.file(new URL("./doctor.ts", import.meta.url)).text();
		expect(src).not.toMatch(/writeFile|renameSync|appendFile|mkdirSync|unlinkSync|rmSync/);
	});

	test("apply writes only what the proposal listed, then re-runs", async () => {
		const { docker } = fakeDocker([coolifyProxy]);
		let listen = "127.0.0.1:8443";
		const env = envOf(docker);
		env.hosting = () => ({ enabled: true, domain: "apps.example.com", tls: "off", listen, listenFrom: "machine", ownProxy: "yard-proxy" });
		env.probe = async () => (listen.startsWith("10.0.5.1") ? okRoute : badRoute);
		const first = (await runDoctor(env)).report;
		const written: [string, string][] = [];
		const out = await applyProposal(env, first.proposal!.id, { setListen: (l) => {
				listen = l;
			}, writeFile: (p, t) => void written.push([p, t]) });
		expect(written).toHaveLength(1);
		expect(written[0]![0]).toBe("/data/coolify/proxy/dynamic/yard.yaml");
		expect(written[0]![1]).toContain("10.0.5.1:8443");
		expect(out.applied).toHaveLength(2);
		expect(out.report.route?.ok).toBe(true);
		expect(out.report.proposal).toBeNull();
	});

	test("a stale proposal id is refused and nothing is written", async () => {
		const { docker } = fakeDocker([coolifyProxy]);
		const env = envOf(docker, { probe: async () => badRoute });
		const written: string[] = [];
		await expect(applyProposal(env, "not-the-id", { setListen: () => void written.push("listen"), writeFile: () => void written.push("file") })).rejects.toBeInstanceOf(StaleProposalError);
		expect(written).toEqual([]);
	});

	test("a directory the runner cannot write leaves the file as a manual step; the listen change stays applicable", async () => {
		const { docker } = fakeDocker([coolifyProxy]);
		const { report } = await runDoctor(envOf(docker, { probe: async () => badRoute, canWrite: () => false }));
		expect(report.proposal!.applicable).toBe(true);
		expect(report.proposal!.manual.join("\n")).toContain("Paste the route file");
	});
});

describe("hosting doctor: network pool", () => {
	const pool = { cidr: "10.213.0.0/16", prefix: 24 };
	const check = (r: Awaited<ReturnType<typeof runDoctor>>) => r.report.checks.find((c) => c.id === "network-pool")!;

	test("ok with room left, counting what Docker and the host's routes take", async () => {
		const docker = new FakeDocker({ networks: true });
		docker.addNetwork("a", "10.213.0.0/24");
		docker.addNetwork("b", "10.213.1.0/24");
		const c = check(await runDoctor(envOf(docker, { networkPool: pool, routes: ["10.213.8.0/22"] })));
		expect(c).toMatchObject({ status: "ok" });
		expect(c.reason).toBe("6 of 256 subnets of 10.213.0.0/16 in use (/24 each).");
	});

	test("a warning above 80%", async () => {
		const docker = new FakeDocker({ networks: true });
		docker.addNetwork("lan", "10.213.0.0/17");
		docker.addNetwork("more", "10.213.128.0/18");
		docker.addNetwork("most", "10.213.192.0/19");
		const c = check(await runDoctor(envOf(docker, { networkPool: pool, routes: [] })));
		expect(c.status).toBe("warn");
		expect(c.reason).toContain("widen RUNNER_NETWORK_POOL");
	});

	test("a warning when the pool is Docker's own", async () => {
		const c = check(await runDoctor(envOf(new FakeDocker({ networks: true }), { networkPool: "docker" })));
		expect(c.status).toBe("warn");
		expect(c.reason).toContain("RUNNER_NETWORK_POOL=docker");
	});
});
