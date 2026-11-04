/**
 * Yard's Docker networks: created by Docker while its pools have room, pruned and tried again when they do not, then
 * given a /24 of `RUNNER_NETWORK_POOL`; the error when nothing is free; and the prune of unused `yard-net-*` networks.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createYardNetwork, DEFAULT_NETWORK_POOL, parseNetworkPool, POOL_EXHAUSTED_CODE, pruneYardNetworks, registerNetworkPruner, setNetworkPool } from "./docker-networks.ts";
import { RpcError } from "./rpc.ts";
import { FakeDocker } from "./testing/fake-docker.ts";

function tracked() {
	const docker = new FakeDocker();
	docker.trackNetworks = true;
	return { docker, run: (a: string[]) => docker.run(a) };
}
const creates = (d: FakeDocker) => d.calls.filter((c) => c[0] === "network" && c[1] === "create");
const subnetOf = (c: string[]) => (c.includes("--subnet") ? c[c.indexOf("--subnet") + 1] : null);

afterEach(() => setNetworkPool(DEFAULT_NETWORK_POOL));

describe("createYardNetwork", () => {
	test("an existing network is left alone", async () => {
		const { docker, run } = tracked();
		docker.nets.set("yard-net-a", { subnet: "172.17.0.0/16", labels: {} });
		await createYardNetwork(run, "yard-net-a");
		expect(creates(docker)).toHaveLength(0);
	});

	test("a new one is created by Docker, without a subnet, with its labels and bridge name", async () => {
		const { docker, run } = tracked();
		await createYardNetwork(run, "yard-box-ws1", { labels: { "yard.workspace": "ws1" }, bridgeName: "yardb123" });
		const [c] = creates(docker);
		expect(c).toEqual(["network", "create", "--driver", "bridge", "-o", "com.docker.network.bridge.name=yardb123", "--label", "yard.workspace=ws1", "yard-box-ws1"]);
	});

	test("another start creating it in between counts as created", async () => {
		const { docker, run } = tracked();
		docker.handler = (a) => (a[1] === "create" ? { code: 1, stdout: "", stderr: "Error response from daemon: network with name yard-net-a already exists" } : null);
		await createYardNetwork(run, "yard-net-a");
	});

	test("any other failure is reported as before, with the caller's wording", async () => {
		const { docker, run } = tracked();
		docker.handler = (a) => (a[1] === "create" ? { code: 1, stdout: "", stderr: "permission denied\n" } : null);
		expect(createYardNetwork(run, "yard-net-a")).rejects.toThrow("docker network create yard-net-a: permission denied");
		expect(createYardNetwork(run, "yard-box-a", { failure: (e) => new RpcError("docker_network_failed", `could not: ${e}`) })).rejects.toMatchObject({ code: "docker_network_failed", message: "could not: permission denied" });
		expect(creates(docker).every((c) => subnetOf(c) === null)).toBe(true);
	});

	test("full pools: unused networks are pruned once and Docker is asked again", async () => {
		const { docker, run } = tracked();
		docker.poolFull = true;
		let pruned = 0;
		const off = registerNetworkPruner(async () => {
			pruned++;
			docker.poolFull = false;
			return ["yard-net-old"];
		});
		try {
			await createYardNetwork(run, "yard-net-a");
		} finally {
			off();
		}
		expect(pruned).toBe(1);
		expect(creates(docker).map(subnetOf)).toEqual([null, null]);
		expect(docker.nets.get("yard-net-a")?.subnet).toBe("172.17.0.0/16");
	});

	test("still full: the first /24 of the pool that no network holds", async () => {
		const { docker, run } = tracked();
		docker.poolFull = true;
		docker.nets.set("other", { subnet: "10.213.0.0/24", labels: {} });
		docker.nets.set("next", { subnet: "10.213.1.0/24", labels: {} });
		docker.nets.set("wide", { subnet: "10.213.2.0/23", labels: {} });
		await createYardNetwork(run, "yard-net-a", { labels: { "yard.hosting": "1" } });
		expect(docker.nets.get("yard-net-a")?.subnet).toBe("10.213.4.0/24");
		expect(creates(docker).at(-1)).toContain("yard.hosting=1");
	});

	test("a /24 taken since it was read ('Pool overlaps'): the next one", async () => {
		const { docker, run } = tracked();
		docker.poolFull = true;
		let raced = false;
		docker.handler = (a) => {
			if (a[1] === "create" && subnetOf(a) === "10.213.0.0/24" && !raced) {
				raced = true;
				return { code: 1, stdout: "", stderr: "Error response from daemon: invalid pool request: Pool overlaps with other one on this address space" };
			}
			return null;
		};
		await createYardNetwork(run, "yard-net-a");
		expect(docker.nets.get("yard-net-a")?.subnet).toBe("10.213.1.0/24");
	});

	test("two starts at once on a full daemon get different subnets", async () => {
		const { docker, run } = tracked();
		docker.poolFull = true;
		await Promise.all([createYardNetwork(run, "yard-net-a"), createYardNetwork(run, "yard-net-b"), createYardNetwork(run, "yard-net-a")]);
		expect(docker.nets.get("yard-net-a")?.subnet).toBe("10.213.0.0/24");
		expect(docker.nets.get("yard-net-b")?.subnet).toBe("10.213.1.0/24");
	});

	test("pool full or off: a typed error naming the network and the fix", async () => {
		const { docker, run } = tracked();
		docker.poolFull = true;
		setNetworkPool("10.9.0.0/22");
		for (let i = 0; i < 4; i++) await createYardNetwork(run, `yard-net-${i}`);
		const err = await createYardNetwork(run, "yard-net-x").catch((e) => e);
		expect(err).toBeInstanceOf(RpcError);
		expect(err.code).toBe(POOL_EXHAUSTED_CODE);
		expect(err.message).toStartWith(`${POOL_EXHAUSTED_CODE}: Docker has no free address range for the network yard-net-x (4 networks exist)`);
		expect(err.message).toContain("RUNNER_NETWORK_POOL");
		expect(err.message).toContain("default-address-pools");

		setNetworkPool(null);
		const off = await createYardNetwork(run, "yard-net-y").catch((e) => e);
		expect(off.code).toBe(POOL_EXHAUSTED_CODE);
		expect(off.message).toContain("(it is off)");
	});
});

describe("parseNetworkPool", () => {
	test("default, off, a valid range, and anything else", () => {
		expect(parseNetworkPool(undefined)).toBe("10.213.0.0/16");
		expect(parseNetworkPool("off")).toBeNull();
		expect(parseNetworkPool("172.80.0.0/18")).toBe("172.80.0.0/18");
		// Normalised to the range's start.
		expect(parseNetworkPool("10.50.3.7/16")).toBe("10.50.0.0/16");
		for (const bad of ["10.0.0.0/8", "10.0.0.0/24", "nonsense", "300.1.1.1/16"]) expect(parseNetworkPool(bad)).toBe(DEFAULT_NETWORK_POOL);
	});
});

describe("pruneYardNetworks", () => {
	/** Networks by name with labels, and the containers on each. */
	function daemon(nets: Record<string, { labels: Record<string, string>; containers: string[] }>) {
		const docker = new FakeDocker();
		const removed: string[] = [];
		docker.handler = (a) => {
			if (a[0] === "network" && a[1] === "ls") {
				const want = a.filter((_, i) => a[i - 1] === "--filter" && a[i]!.startsWith("label=")).map((f) => f.slice(6));
				const lines = Object.entries(nets)
					.filter(([n, v]) => n.includes("yard-net-") && want.every((w) => `${w.split("=")[0]}=${v.labels[w.split("=")[0]!]}` === w))
					.map(([n, v]) => `${n}\t${Object.entries(v.labels).map(([k, x]) => `${k}=${x}`).join(",")}`);
				return { code: 0, stdout: lines.join("\n"), stderr: "" };
			}
			if (a[0] === "ps") {
				const net = a[a.indexOf("--filter") + 1]!.slice("network=".length);
				return { code: 0, stdout: (nets[net]?.containers ?? []).join("\n"), stderr: "" };
			}
			return null;
		};
		const run = (a: string[]) => docker.run(a);
		const opts = (keep: string[] = []) => ({
			labels: { "yard.hosting": "1", "yard.runner": "r1" },
			keep: () => new Set(keep),
			ignore: (c: string) => c.startsWith("yard-proxy-") || c === "runner-self",
			remove: async (n: string) => void removed.push(n),
		});
		return { run, removed, opts };
	}
	const mine = { "yard.hosting": "1", "yard.runner": "r1" };

	test("removes an empty yard-net network, and one with only the proxy and the runner on it", async () => {
		const { run, removed, opts } = daemon({ "yard-net-ctr-a": { labels: mine, containers: [] }, "yard-net-ctr-b": { labels: mine, containers: ["yard-proxy-r1", "runner-self"] } });
		expect(await pruneYardNetworks(run, opts())).toEqual(["yard-net-ctr-a", "yard-net-ctr-b"]);
		expect(removed).toEqual(["yard-net-ctr-a", "yard-net-ctr-b"]);
	});

	test("keeps a network with an app container (stopped ones count), and the networks it is told to keep", async () => {
		const { run, removed, opts } = daemon({ "yard-net-ctr-a": { labels: mine, containers: ["yard-app-hin-1"] }, "yard-net-ctr-b": { labels: mine, containers: [] } });
		expect(await pruneYardNetworks(run, opts(["yard-net-ctr-b"]))).toEqual([]);
		expect(removed).toEqual([]);
	});

	test("never touches another name, another runner's network, or one without Yard's label", async () => {
		const { run, removed, opts } = daemon({
			"yard-box-ws1": { labels: mine, containers: [] },
			"yard-ws-ws1": { labels: mine, containers: [] },
			"yard-proxy-r1": { labels: mine, containers: [] },
			bridge: { labels: {}, containers: [] },
			"my-yard-net-thing": { labels: mine, containers: [] },
			"yard-net-other": { labels: { "yard.hosting": "1", "yard.runner": "r2" }, containers: [] },
			"yard-net-unlabelled": { labels: {}, containers: [] },
		});
		expect(await pruneYardNetworks(run, opts())).toEqual([]);
		expect(removed).toEqual([]);
	});

	test("a removal that fails is skipped, the rest go on", async () => {
		const { run, opts } = daemon({ "yard-net-a": { labels: mine, containers: [] }, "yard-net-b": { labels: mine, containers: [] } });
		const o = { ...opts(), remove: async (n: string) => {
			if (n === "yard-net-a") throw new Error("in use");
		} };
		expect(await pruneYardNetworks(run, o)).toEqual(["yard-net-b"]);
	});
});
