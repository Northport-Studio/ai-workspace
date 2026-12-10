import { describe, expect, test } from "bun:test";
import { createNetwork, hostRoutes, NetworkPoolExhausted, overlaps, parseCidr, parseNetworkPool, pickSubnet, usedSubnets } from "./net-pool.ts";
import { FakeDocker } from "./testing/fake-docker.ts";

const pool = { cidr: "10.213.0.0/16", prefix: 24 };
const c = (s: string) => parseCidr(s)!;

describe("subnet arithmetic", () => {
	test("parses and normalises a range", () => {
		expect(c("10.213.5.7/16")).toEqual(c("10.213.0.0/16"));
		expect(parseCidr("10.300.0.0/16")).toBeNull();
		expect(parseCidr("fd00::/64")).toBeNull();
	});

	test("overlap in both directions, and none for neighbours", () => {
		expect(overlaps(c("10.213.0.0/16"), c("10.213.4.0/24"))).toBe(true);
		expect(overlaps(c("10.213.4.0/24"), c("10.213.0.0/16"))).toBe(true);
		expect(overlaps(c("10.213.4.0/24"), c("10.213.5.0/24"))).toBe(false);
		expect(overlaps(c("0.0.0.0/0"), c("10.0.0.0/8"))).toBe(true);
	});
});

describe("pickSubnet", () => {
	test("the first free subnet of the pool", () => {
		expect(pickSubnet(pool, [])).toBe("10.213.0.0/24");
		expect(pickSubnet(pool, ["172.17.0.0/16", "10.213.0.0/24"])).toBe("10.213.1.0/24");
	});

	test("skips subnets that overlap a wider network in use (made by hand, or by another runner)", () => {
		expect(pickSubnet(pool, ["10.213.0.0/22"])).toBe("10.213.4.0/24");
		expect(pickSubnet(pool, ["10.213.0.0/24", "10.213.1.128/25"])).toBe("10.213.2.0/24");
	});

	test("a full pool has none", () => {
		expect(pickSubnet(pool, ["10.213.0.0/16"])).toBeNull();
		expect(pickSubnet({ cidr: "10.213.0.0/23", prefix: 24 }, ["10.213.0.0/24", "10.213.1.0/24"])).toBeNull();
	});
});

describe("host routes", () => {
	test("read from /proc/net/route, the default route left out", () => {
		const text = [
			"Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT",
			"eth0\t00000000\t0101A8C0\t0003\t0\t0\t100\t00000000\t0\t0\t0",
			"eth0\t0000D50A\t00000000\t0001\t0\t0\t100\t0000FFFF\t0\t0\t0",
			"wg0\t0004D50A\t00000000\t0001\t0\t0\t0\t00FFFFFF\t0\t0\t0",
		].join("\n");
		expect(hostRoutes(() => text)).toEqual(["10.213.0.0/16", "10.213.4.0/24"]);
	});

	test("an unreadable file is no routes", () => {
		expect(
			hostRoutes(() => {
				throw new Error("ENOENT");
			}),
		).toEqual([]);
	});

	test("a LAN route over the pool keeps the runner off it", () => {
		// A /22 VPN route on 10.213.0.0: the first four /24s are left alone.
		const routes = hostRoutes(() => "h\nwg0\t0000D50A\t00000000\t0001\t0\t0\t0\t00FCFFFF\t0\t0\t0");
		expect(routes).toEqual(["10.213.0.0/22"]);
		expect(pickSubnet(pool, routes)).toBe("10.213.4.0/24");
	});
});

describe("parseNetworkPool", () => {
	test("defaults, docker, and a custom range", () => {
		expect(parseNetworkPool(undefined, undefined)).toEqual({ cidr: "10.213.0.0/16", prefix: 24 });
		expect(parseNetworkPool("docker", undefined)).toBe("docker");
		expect(parseNetworkPool("10.50.3.0/20", "26")).toEqual({ cidr: "10.50.0.0/20", prefix: 26 });
	});

	test("a wrong value names the variable", () => {
		expect(() => parseNetworkPool("10.213.0.0", undefined)).toThrow(/RUNNER_NETWORK_POOL/);
		expect(() => parseNetworkPool(undefined, "30")).toThrow(/RUNNER_NETWORK_PREFIX/);
		expect(() => parseNetworkPool(undefined, "abc")).toThrow(/RUNNER_NETWORK_PREFIX/);
		expect(() => parseNetworkPool("10.0.0.0/26", "24")).toThrow(/RUNNER_NETWORK_PREFIX/);
	});
});

describe("createNetwork", () => {
	const run = (d: FakeDocker) => (args: string[]) => d.run(args);

	test("passes a free subnet of the pool and skips what Docker already has", async () => {
		const d = new FakeDocker({ networks: true });
		d.addNetwork("by-hand", "10.213.0.0/24");
		const r = await createNetwork(run(d), "yard-net-a", ["--driver", "bridge"], { pool, routes: [] });
		expect(r.code).toBe(0);
		expect(d.subnetOf("yard-net-a")).toBe("10.213.1.0/24");
		await createNetwork(run(d), "yard-net-b", ["--driver", "bridge"], { pool, routes: [] });
		expect(d.subnetOf("yard-net-b")).toBe("10.213.2.0/24");
		expect((await usedSubnets(run(d))).networks).toBe(3);
	});

	test("a subnet taken in between is skipped, and the next one used", async () => {
		const d = new FakeDocker({ networks: true });
		let raced = false;
		d.handler = (args) => {
			if (!raced && args[0] === "network" && args[1] === "create") {
				raced = true;
				// Another start takes 10.213.0.0/24 after this one read what is in use.
				d.addNetwork("other", "10.213.0.0/24");
			}
			return null;
		};
		await createNetwork(run(d), "yard-net-a", [], { pool, routes: [] });
		expect(d.subnetOf("yard-net-a")).toBe("10.213.1.0/24");
	});

	test("docker: no --subnet, as before", async () => {
		const d = new FakeDocker({ networks: true });
		await createNetwork(run(d), "yard-net-a", [], { pool: "docker" });
		expect(d.calls.find((a) => a[1] === "create")).not.toContain("--subnet");
	});

	test("a full pool throws, after one chance to free addresses", async () => {
		const d = new FakeDocker({ networks: true });
		const small = { cidr: "10.213.0.0/23", prefix: 24 };
		d.addNetwork("x", "10.213.0.0/24");
		d.addNetwork("y", "10.213.1.0/24");
		let sweeps = 0;
		const err = await createNetwork(run(d), "yard-net-a", [], { pool: small, routes: [], onExhausted: async () => void sweeps++ }).catch((e) => e);
		expect(err).toBeInstanceOf(NetworkPoolExhausted);
		expect(sweeps).toBe(1);
		expect(err.message).toBe("The computer has no network addresses left for this project (2 networks in use). Stop apps of finished projects, or widen RUNNER_NETWORK_POOL on the runner.");
		// The sweep freeing one is enough.
		const ok = await createNetwork(run(d), "yard-net-a", [], { pool: small, routes: [], onExhausted: async () => void d.removeNetwork("y") });
		expect(ok.code).toBe(0);
		expect(d.subnetOf("yard-net-a")).toBe("10.213.1.0/24");
	});

	test("Docker's own pools exhausted (pool docker): sweep once and retry", async () => {
		const d = new FakeDocker({ networks: true, defaultPools: 1 });
		d.addNetwork("old", null);
		const ok = await createNetwork(run(d), "yard-net-a", [], { pool: "docker", onExhausted: async () => void d.removeNetwork("old") });
		expect(ok.code).toBe(0);
		const err = await createNetwork(run(d), "yard-net-b", [], { pool: "docker" }).catch((e) => e);
		expect(err).toBeInstanceOf(NetworkPoolExhausted);
		expect(err.message).not.toContain("predefined");
	});
});
