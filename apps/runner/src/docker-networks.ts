/**
 * Creating and pruning the Docker networks the runner makes (`yard-net-…`, `yard-box-…`, `yard-ws-…`, `yard-proxy-…`).
 *
 * Docker hands every new network a whole subnet from its default address pools: about 30 networks on a stock daemon
 * (172.17–172.31 as /16s, 192.168.0.0/16 as /20s). When those are used up, `docker network create` answers "all
 * predefined address pools have been fully subnetted". Then this helper prunes the runner's unused networks once
 * (the registered pruners), tries again, and if Docker is still full gives the network a /24 of Yard's own pool
 * (`RUNNER_NETWORK_POOL`, default 10.213.0.0/16) with `--subnet`.
 *
 * Not verified against a real Docker here (none in the build environment): the error texts matched below are the
 * daemon's own (libnetwork's `ErrNoAvailablePool` / "Pool overlaps with other one on this address space").
 */
import { log } from "./log.ts";
import { RpcError } from "./rpc.ts";

/** Runs `docker <args>`. Hosting's `Docker.run` fits as is; a `HostExec` as `(a) => exec(["docker", ...a])`. */
export type DockerRun = (args: string[]) => Promise<{ code: number; stdout: string; stderr: string }>;

export const DEFAULT_NETWORK_POOL = "10.213.0.0/16";
export const POOL_EXHAUSTED_CODE = "docker_network_pool_exhausted";

const EXHAUSTED = /all predefined address pools have been fully subnetted|could not find an available, non-overlapping ipv4 address pool/i;
const OVERLAPS = /pool overlaps|overlaps with/i;
const EXISTS = /already exists/i;

export const isPoolExhausted = (stderr: string) => EXHAUSTED.test(stderr);

/** An IPv4 CIDR as a number range. */
interface Cidr {
	base: number;
	prefix: number;
}

function parseCidr(text: string): Cidr | null {
	const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(text.trim());
	if (!m) return null;
	const octets = m.slice(1, 5).map(Number);
	const prefix = Number(m[5]);
	if (octets.some((o) => o > 255) || prefix > 32) return null;
	const ip = ((octets[0]! << 24) | (octets[1]! << 16) | (octets[2]! << 8) | octets[3]!) >>> 0;
	const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
	return { base: (ip & mask) >>> 0, prefix };
}

const size = (c: Cidr) => 2 ** (32 - c.prefix);
const overlaps = (a: Cidr, b: Cidr) => a.base < b.base + size(b) && b.base < a.base + size(a);
const format = (c: Cidr) => `${[24, 16, 8, 0].map((s) => (c.base >>> s) & 255).join(".")}/${c.prefix}`;

/**
 * Reads `RUNNER_NETWORK_POOL`: unset → the default, `off` → no fallback (null), an IPv4 CIDR of /16–/22 → that one.
 * Anything else logs a warning and gives the default.
 */
export function parseNetworkPool(value: string | undefined): string | null {
	if (value === undefined || value.trim() === "") return DEFAULT_NETWORK_POOL;
	if (/^(off|0|false|no|none)$/i.test(value.trim())) return null;
	const c = parseCidr(value);
	if (c && c.prefix >= 16 && c.prefix <= 22) return format(c);
	log.warn("network_pool_invalid", { value, note: `RUNNER_NETWORK_POOL must be an IPv4 range from /16 to /22 or "off"; using ${DEFAULT_NETWORK_POOL}` });
	return DEFAULT_NETWORK_POOL;
}

let pool: string | null = DEFAULT_NETWORK_POOL;
/** Set once at start from the runner's config (`networkPool`). */
export function setNetworkPool(value: string | null): void {
	pool = value;
}
export const networkPool = () => pool;

/** What prunes the runner's unused networks; hosting registers one per `Apps`. */
const pruners = new Set<() => Promise<string[]>>();
export function registerNetworkPruner(prune: () => Promise<string[]>): () => void {
	pruners.add(prune);
	return () => void pruners.delete(prune);
}

async function runPruners(): Promise<number> {
	let removed = 0;
	for (const prune of [...pruners]) removed += (await prune().catch(() => [])).length;
	return removed;
}

/** Fallback allocations run one at a time, so two starts in this process never pick the same /24. */
let allocating: Promise<unknown> = Promise.resolve();

/** The IPv4 subnets every Docker network on this daemon holds. */
async function usedSubnets(run: DockerRun): Promise<Cidr[]> {
	const ids = await run(["network", "ls", "-q"]);
	if (ids.code !== 0) return [];
	const list = ids.stdout.split(/\s+/).filter(Boolean);
	if (!list.length) return [];
	const r = await run(["network", "inspect", "--format", "{{range .IPAM.Config}}{{.Subnet}} {{end}}", ...list]);
	if (r.code !== 0) return [];
	return r.stdout
		.split(/\s+/)
		.map(parseCidr)
		.filter((c): c is Cidr => c !== null);
}

async function count(run: DockerRun): Promise<number> {
	const r = await run(["network", "ls", "-q"]);
	return r.code === 0 ? r.stdout.split(/\s+/).filter(Boolean).length : 0;
}

export interface CreateNetworkOptions {
	labels?: Record<string, string>;
	/** `com.docker.network.bridge.name`: box networks name their bridge `yardb…` for the metadata rule. */
	bridgeName?: string;
	/** The error for any failure other than exhausted pools; the callers keep their own wording. */
	failure?: (stderr: string) => Error;
}

/**
 * Creates a bridge network unless it exists. Docker picks the subnet; when its pools are full, the runner's unused
 * networks are pruned and it tries again, then a free /24 of `RUNNER_NETWORK_POOL` is given with `--subnet`.
 * Throws `RpcError(docker_network_pool_exhausted)` when none of that finds room.
 */
export async function createYardNetwork(run: DockerRun, name: string, o: CreateNetworkOptions = {}): Promise<void> {
	if ((await run(["network", "inspect", "--format", "{{.Id}}", name])).code === 0) return;
	const args = (subnet?: string) => [
		"network",
		"create",
		"--driver",
		"bridge",
		...(o.bridgeName ? ["-o", `com.docker.network.bridge.name=${o.bridgeName}`] : []),
		...Object.entries(o.labels ?? {}).flatMap(([k, v]) => ["--label", `${k}=${v}`]),
		...(subnet ? ["--subnet", subnet] : []),
		name,
	];
	const fail = (stderr: string) => (o.failure ? o.failure(stderr.trim()) : new Error(`docker network create ${name}: ${stderr.trim()}`));

	let r = await run(args());
	// Another start may have created it in between.
	if (r.code === 0 || EXISTS.test(r.stderr)) return;
	if (!isPoolExhausted(r.stderr)) throw fail(r.stderr);

	const pruned = await runPruners();
	if (pruned > 0) {
		log.info("docker_network_pool_full", { network: name, pruned, note: "unused networks removed; trying again" });
		r = await run(args());
		if (r.code === 0 || EXISTS.test(r.stderr)) return;
		if (!isPoolExhausted(r.stderr)) throw fail(r.stderr);
	}

	const range = pool ? parseCidr(pool) : null;
	if (range) {
		const done = allocating.then(() => fromPool(run, name, range, args, fail));
		allocating = done.catch(() => {});
		if (await done) return;
	}
	const n = await count(run);
	throw new RpcError(
		POOL_EXHAUSTED_CODE,
		`${POOL_EXHAUSTED_CODE}: Docker has no free address range for the network ${name} (${n} networks exist). ` +
			`Remove unused networks (docker network prune), set RUNNER_NETWORK_POOL to a free range${pool ? ` (${pool} is full)` : " (it is off)"}, ` +
			`or add default-address-pools to the Docker daemon's daemon.json.`,
	);
}

/** Tries each free /24 of the pool in turn; false when the pool has none left. */
async function fromPool(run: DockerRun, name: string, range: Cidr, args: (subnet?: string) => string[], fail: (stderr: string) => Error): Promise<boolean> {
	const used = await usedSubnets(run);
	const slots = size(range) / 256;
	for (let i = 0; i < slots; i++) {
		const subnet: Cidr = { base: range.base + i * 256, prefix: 24 };
		if (used.some((u) => overlaps(u, subnet))) continue;
		const r = await run(args(format(subnet)));
		if (r.code === 0) {
			log.info("docker_network_from_pool", { network: name, subnet: format(subnet), note: "Docker's own pools are full" });
			return true;
		}
		if (EXISTS.test(r.stderr)) return true;
		// Taken by another process since it was read: the next one.
		if (OVERLAPS.test(r.stderr)) continue;
		throw fail(r.stderr);
	}
	return false;
}

export interface PruneOptions {
	/** Only networks with all these labels (`yard.hosting=1`, this runner's `yard.runner`). */
	labels: Record<string, string>;
	/** Networks not to remove: those of apps starting now. Asked again right before each removal. */
	keep: () => Set<string>;
	/** Containers that do not count as users of a network: the proxy and the runner's own, which leave first. */
	ignore: (container: string) => boolean;
	/** Removes one network (leaving it first); hosting's `Apps.removeNetwork`. */
	remove: (network: string) => Promise<void>;
	/** Only networks whose labels pass (an org's own). */
	owned?: (labels: Record<string, string>) => boolean;
}

/**
 * Removes the runner's `yard-net-*` networks that no app container (running or stopped) uses. Never a network of
 * another name (`yard-box-*`, `yard-ws-*`, `yard-proxy-*`, Docker's own, anyone else's). Returns the removed names.
 */
export async function pruneYardNetworks(run: DockerRun, o: PruneOptions): Promise<string[]> {
	const filters = Object.entries(o.labels).flatMap(([k, v]) => ["--filter", `label=${k}=${v}`]);
	const ls = await run(["network", "ls", "--filter", "name=yard-net-", ...filters, "--format", "{{.Name}}\t{{.Labels}}"]);
	if (ls.code !== 0) return [];
	const removed: string[] = [];
	for (const line of ls.stdout.split("\n")) {
		const [name = "", labelText = ""] = line.split("\t");
		const network = name.trim();
		// `name=` filters match anywhere in the name: checked again here.
		if (!network.startsWith("yard-net-")) continue;
		const labels = Object.fromEntries(
			labelText
				.split(",")
				.filter((p) => p.includes("="))
				.map((p) => [p.slice(0, p.indexOf("=")).trim(), p.slice(p.indexOf("=") + 1).trim()]),
		);
		if (Object.entries(o.labels).some(([k, v]) => labels[k] !== v)) continue;
		if (o.owned && !o.owned(labels)) continue;
		if (o.keep().has(network)) continue;
		const users = await run(["ps", "-a", "--filter", `network=${network}`, "--format", "{{.Names}}"]);
		if (users.code !== 0) continue;
		if (users.stdout.split(/\s+/).some((c) => c && !o.ignore(c))) continue;
		if (o.keep().has(network)) continue;
		try {
			await o.remove(network);
			removed.push(network);
		} catch (err) {
			log.warn("docker_network_prune_failed", { network, error: err instanceof Error ? err.message : String(err) });
		}
	}
	if (removed.length) log.info("docker_networks_pruned", { removed });
	return removed;
}
