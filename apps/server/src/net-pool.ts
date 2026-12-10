/**
 * Subnets for the Docker networks the runner creates (project, proxy, box and sidecar networks).
 *
 * Without `--subnet`, every `docker network create` takes a whole range from the daemon's default pools (a /16 of
 * 172.17–172.31 or a /20 of 192.168.0.0/16): about 31 networks per daemon, after which Docker answers "all predefined
 * address pools have been fully subnetted". The runner instead hands each network a small subnet (a /24 by default)
 * of a range of its own, `RUNNER_NETWORK_POOL` (10.213.0.0/16 by default), skipping any subnet already used by a
 * Docker network or on one of the host's routes. `RUNNER_NETWORK_POOL=docker` leaves the choice to Docker, as before.
 */
import { readFileSync } from "node:fs";

/** A range the runner carves `prefix`-sized subnets from, or `docker` to pass no `--subnet`. */
export type NetworkPool = { cidr: string; prefix: number } | "docker";

export const DEFAULT_NETWORK_POOL: NetworkPool = { cidr: "10.213.0.0/16", prefix: 24 };

/** The smallest and largest subnet the runner hands out (`RUNNER_NETWORK_PREFIX`). */
export const MIN_PREFIX = 20;
export const MAX_PREFIX = 28;

/** Runs `docker <args>` and answers its exit code and output. */
export type DockerRun = (args: string[]) => Promise<{ code: number; stdout: string; stderr: string }>;

/** No subnet of the pool is free, even after networks no app uses were removed. */
export class NetworkPoolExhausted extends Error {
	constructor(
		readonly pool: NetworkPool,
		/** How many Docker networks exist (all of them, not only the runner's). */
		readonly inUse: number,
	) {
		super(
			`The computer has no network addresses left for this project (${inUse} networks in use). Stop apps of finished projects, or widen RUNNER_NETWORK_POOL on the runner.`,
		);
		this.name = "NetworkPoolExhausted";
	}
}

/** Docker's answer when its default pools are used up. */
export const POOLS_EXHAUSTED = /fully subnetted|could not find an available, non-overlapping/i;
/** Docker's answer when the subnet asked for is taken (another start took it in between). */
const OVERLAPS = /overlap/i;

// ---------------------------------------------------------------- IPv4 arithmetic

interface Cidr {
	base: number;
	bits: number;
}

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/;

/** `a.b.c.d/n` → its network address (host bits cleared) and length; null when it is not one. */
export function parseCidr(text: string): Cidr | null {
	const m = IPV4.exec(text.trim());
	if (!m) return null;
	const octets = m.slice(1, 5).map(Number);
	const bits = Number(m[5]);
	if (octets.some((o) => o > 255) || bits > 32) return null;
	const addr = ((octets[0]! << 24) | (octets[1]! << 16) | (octets[2]! << 8) | octets[3]!) >>> 0;
	return { base: (addr & mask(bits)) >>> 0, bits };
}

const mask = (bits: number) => (bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0);
const formatCidr = (c: Cidr) => `${c.base >>> 24}.${(c.base >>> 16) & 255}.${(c.base >>> 8) & 255}.${c.base & 255}/${c.bits}`;

/** Whether two ranges share any address. */
export function overlaps(a: Cidr, b: Cidr): boolean {
	const m = mask(Math.min(a.bits, b.bits));
	return ((a.base & m) >>> 0) === ((b.base & m) >>> 0);
}

/**
 * `RUNNER_NETWORK_POOL` and `RUNNER_NETWORK_PREFIX` → the pool. Unset: the default. A wrong value throws with the
 * variable's name, so the runner stops at start-up instead of failing at the first network.
 */
export function parseNetworkPool(pool: string | undefined, prefix: string | undefined): NetworkPool {
	const raw = pool?.trim() || "";
	if (raw.toLowerCase() === "docker") return "docker";
	const cidrText = raw || (DEFAULT_NETWORK_POOL as { cidr: string }).cidr;
	const cidr = parseCidr(cidrText);
	if (!cidr) throw new Error(`RUNNER_NETWORK_POOL must be an IPv4 range such as 10.213.0.0/16, or "docker" (got ${JSON.stringify(pool)})`);
	const p = prefix?.trim() ? Number(prefix.trim()) : 24;
	if (!Number.isInteger(p) || p < MIN_PREFIX || p > MAX_PREFIX) throw new Error(`RUNNER_NETWORK_PREFIX must be a whole number from ${MIN_PREFIX} to ${MAX_PREFIX} (got ${JSON.stringify(prefix)})`);
	if (p < cidr.bits) throw new Error(`RUNNER_NETWORK_PREFIX (/${p}) must not be wider than RUNNER_NETWORK_POOL (${formatCidr(cidr)})`);
	return { cidr: formatCidr(cidr), prefix: p };
}

/** How many subnets a pool holds. */
export function poolSize(pool: Exclude<NetworkPool, "docker">): number {
	return 2 ** (pool.prefix - parseCidr(pool.cidr)!.bits);
}

/** The subnets of the pool, in order. */
function* candidates(pool: Exclude<NetworkPool, "docker">): Generator<Cidr> {
	const range = parseCidr(pool.cidr)!;
	const step = 2 ** (32 - pool.prefix);
	for (let i = 0; i < poolSize(pool); i++) yield { base: (range.base + i * step) >>> 0, bits: pool.prefix };
}

/** The first subnet of the pool that overlaps none of `used`; null when there is none. */
export function pickSubnet(pool: Exclude<NetworkPool, "docker">, used: string[]): string | null {
	const taken = used.map(parseCidr).filter((c): c is Cidr => c !== null);
	for (const c of candidates(pool)) if (!taken.some((t) => overlaps(c, t))) return formatCidr(c);
	return null;
}

// ---------------------------------------------------------------- what is in use

/** The IPv4 subnets of every Docker network, and how many networks there are. Only `network ls` and `network inspect`. */
export async function usedSubnets(run: DockerRun): Promise<{ subnets: string[]; networks: number }> {
	const ls = await run(["network", "ls", "-q"]);
	if (ls.code !== 0) return { subnets: [], networks: 0 };
	const ids = ls.stdout.split("\n").map((l) => l.trim()).filter(Boolean);
	if (!ids.length) return { subnets: [], networks: 0 };
	const inspect = await run(["network", "inspect", ...ids]);
	const subnets: string[] = [];
	try {
		const raw = JSON.parse(inspect.stdout || "[]") as { IPAM?: { Config?: { Subnet?: string }[] | null } }[];
		for (const n of raw) for (const c of n?.IPAM?.Config ?? []) if (c?.Subnet && !c.Subnet.includes(":")) subnets.push(c.Subnet);
	} catch {
		// A network removed between `ls` and `inspect` makes the whole answer fail on some versions: nothing is known.
	}
	return { subnets, networks: ids.length };
}

/** The host's IPv4 routes (`/proc/net/route`), default route left out; none when the file cannot be read. */
export function hostRoutes(read: () => string = () => readFileSync("/proc/net/route", "utf8")): string[] {
	let text: string;
	try {
		text = read();
	} catch {
		return [];
	}
	const out: string[] = [];
	for (const line of text.split("\n").slice(1)) {
		const f = line.trim().split(/\s+/);
		if (f.length < 8) continue;
		// Destination and Mask are little-endian hex.
		const dest = leHex(f[1]!);
		const m = leHex(f[7]!);
		if (dest === null || m === null || m === 0) continue;
		const bits = popcount(m);
		out.push(formatCidr({ base: (dest & mask(bits)) >>> 0, bits }));
	}
	return out;
}

const leHex = (h: string): number | null => {
	if (!/^[0-9a-f]{8}$/i.test(h)) return null;
	const v = Number.parseInt(h, 16);
	return (((v & 255) << 24) | (((v >>> 8) & 255) << 16) | (((v >>> 16) & 255) << 8) | ((v >>> 24) & 255)) >>> 0;
};

const popcount = (v: number) => {
	let n = 0;
	for (let x = v >>> 0; x; x >>>= 1) n += x & 1;
	return n;
};

/** How many subnets of the pool are taken (by a Docker network or a host route), of how many. Read only. */
export async function poolUsage(run: DockerRun, pool: Exclude<NetworkPool, "docker">, routes: string[] = hostRoutes()): Promise<{ used: number; size: number; networks: number }> {
	const { subnets, networks } = await usedSubnets(run);
	const taken = [...subnets, ...routes].map(parseCidr).filter((c): c is Cidr => c !== null);
	let used = 0;
	for (const c of candidates(pool)) if (taken.some((t) => overlaps(c, t))) used++;
	return { used, size: poolSize(pool), networks };
}

// ---------------------------------------------------------------- the pool in effect

let current: NetworkPool = DEFAULT_NETWORK_POOL;

/** Set once at start-up from the runner's config. */
export function setNetworkPool(pool: NetworkPool): void {
	current = pool;
}

export function networkPool(): NetworkPool {
	return current;
}

// ---------------------------------------------------------------- creating a network

export interface CreateNetworkOptions {
	pool?: NetworkPool;
	/** Called once when no address is left; it may free some (remove networks no app uses), then the create is tried again. */
	onExhausted?: () => Promise<void>;
	/** The host's routes; read from `/proc/net/route` when not given. */
	routes?: string[];
}

/**
 * `docker network create <args> <name>` with a free subnet of the pool. Answers Docker's result for anything but a
 * lack of addresses, which throws `NetworkPoolExhausted`. A subnet another create took in between is skipped and the
 * next one tried (three times at most).
 */
export async function createNetwork(run: DockerRun, name: string, args: string[], options: CreateNetworkOptions = {}): Promise<{ code: number; stdout: string; stderr: string }> {
	const pool = options.pool ?? current;
	const routes = pool === "docker" ? [] : (options.routes ?? hostRoutes());
	const tried: string[] = [];
	let swept = false;
	const exhausted = async (): Promise<boolean> => {
		if (swept || !options.onExhausted) return false;
		swept = true;
		await options.onExhausted();
		return true;
	};
	for (let attempt = 0; attempt < 5; attempt++) {
		let subnet: string | null = null;
		if (pool !== "docker") {
			const { subnets, networks } = await usedSubnets(run);
			subnet = pickSubnet(pool, [...subnets, ...routes, ...tried]);
			if (!subnet) {
				if (await exhausted()) continue;
				throw new NetworkPoolExhausted(pool, networks);
			}
		}
		const r = await run(["network", "create", ...(subnet ? ["--subnet", subnet] : []), ...args, name]);
		if (r.code === 0 || /already exists/i.test(r.stderr)) return r;
		if (subnet && OVERLAPS.test(r.stderr) && tried.length < 3) {
			tried.push(subnet);
			continue;
		}
		if (POOLS_EXHAUSTED.test(r.stderr)) {
			if (await exhausted()) continue;
			throw new NetworkPoolExhausted(pool, (await usedSubnets(run)).networks);
		}
		return r;
	}
	throw new NetworkPoolExhausted(pool, (await usedSubnets(run)).networks);
}
