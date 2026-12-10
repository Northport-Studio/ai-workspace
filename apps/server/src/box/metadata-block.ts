import type { HostExec } from "../exec.ts";
import { log } from "../log.ts";
import { BOX_BRIDGE_PREFIX } from "./docker.ts";

/** The cloud instance metadata service (AWS, GCP, Azure, …) and AWS's IPv6 address for it. */
const METADATA = [
	{ tool: "iptables", address: "169.254.169.254/32" },
	{ tool: "ip6tables", address: "fd00:ec2::254/128" },
];

/** The rules, as `iptables` arguments after the action (`-C` to check, `-I` to insert). */
export const metadataRules = () => METADATA.map(({ tool, address }) => ({ tool, rule: ["DOCKER-USER", "-i", `${BOX_BRIDGE_PREFIX}+`, "-d", address, "-j", "DROP"] }));

/**
 * Drops what boxes send to the cloud metadata address, which hands out the machine's own credentials on most clouds.
 * A rule in Docker's `DOCKER-USER` chain, matched on the bridges of box networks (`yardb…`, `box/docker.ts`), so
 * other containers on the host are left alone. Added once (checked with `-C` first); on by default
 * (`RUNNER_BLOCK_METADATA=0` turns it off). Where `iptables` is missing or not allowed (a desktop runner, a runner in
 * a container) it says so and goes on: the block then has to be made on the host.
 */
export async function blockMetadata(exec: HostExec): Promise<boolean> {
	let ok = true;
	for (const { tool, rule } of metadataRules()) {
		const present = await exec([tool, "-w", "5", "-C", ...rule], { timeoutMs: 10_000 }).catch(() => ({ code: 127, stdout: "", stderr: "not found" }));
		if (present.code === 0) continue;
		const added = await exec([tool, "-w", "5", "-I", ...rule], { timeoutMs: 10_000 }).catch(() => ({ code: 127, stdout: "", stderr: "not found" }));
		if (added.code !== 0) {
			ok = false;
			log.warn("metadata_block_unavailable", { tool, error: added.stderr.trim().slice(0, 200), note: "boxes can reach the cloud metadata address; block it on the host (docs/security.md)" });
		}
	}
	return ok;
}
