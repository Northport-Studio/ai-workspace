/**
 * The parts of the hosting doctor that touch the machine: a DNS lookup and one request for the route test, and
 * read-only firewall status. Kept apart from `doctor.ts` so that module stays pure over what it is given.
 */
import { accessSync, constants } from "node:fs";
import type { RouteProbe } from "@yard/shared/protocol";

export async function lookupAddresses(name: string): Promise<string[]> {
	try {
		const { lookup } = await import("node:dns/promises");
		return (await lookup(name, { all: true })).map((a) => a.address).sort();
	} catch {
		return [];
	}
}

/** GET `https://<host>/.well-known/yard-runner` as a visitor would, from this machine. */
export async function probeRoute(host: string, fetcher: typeof fetch = fetch): Promise<RouteProbe> {
	const addresses = await lookupAddresses(host);
	if (!addresses.length) return { addresses, response: { error: "no address" } };
	try {
		const res = await fetcher(`https://${host}/.well-known/yard-runner`, { signal: AbortSignal.timeout(8_000), redirect: "manual" });
		return { addresses, response: { status: res.status, body: (await res.text()).slice(0, 500) } };
	} catch (err) {
		const e = err as { code?: string; message?: string };
		return { addresses, response: { error: `${e.code ?? ""} ${e.message ?? String(err)}`.trim() } };
	}
}

export const canWriteDir = (dir: string): boolean => {
	try {
		accessSync(dir, constants.W_OK);
		return true;
	} catch {
		return false;
	}
};

async function read(cmd: string[]): Promise<{ code: number; out: string } | null> {
	try {
		const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe", stdin: "ignore" });
		const [out, , code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
		return { code, out };
	} catch {
		return null;
	}
}

/** `ufw status` and `iptables -S DOCKER-USER`, only as far as they answer without privilege. Never changes a rule. */
export async function readFirewall(): Promise<{ status: "ok" | "warn" | "skipped"; reason: string }> {
	const ufw = await read(["ufw", "status"]);
	if (ufw && ufw.code === 0 && /Status:/i.test(ufw.out)) {
		if (/Status:\s*inactive/i.test(ufw.out)) return { status: "ok", reason: "ufw is inactive." };
		return { status: "warn", reason: "ufw is active: allow the computer's port from the proxy's network if the route fails." };
	}
	const ipt = await read(["iptables", "-S", "DOCKER-USER"]);
	if (ipt && ipt.code === 0) {
		const drops = ipt.out.split("\n").filter((l) => /-j (DROP|REJECT)/.test(l));
		return drops.length ? { status: "warn", reason: `DOCKER-USER has ${drops.length} drop rule(s): check they do not cover the proxy's network.` } : { status: "ok", reason: "no drop rule in DOCKER-USER." };
	}
	return { status: "skipped", reason: "the firewall cannot be checked without root." };
}
