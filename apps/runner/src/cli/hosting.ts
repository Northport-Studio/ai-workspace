/**
 * `yard runner hosting …` (docs/hosting.md): hosting is a runner feature turned
 * on in the runner's settings in Yard; here are only the parts that stay on
 * this machine, what the runner last reported, and a doctor.
 */
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { hostingListen, type RunnerConfig } from "../config.ts";
import { inContainer } from "../data-dir-mount.ts";
import { readSnapshot } from "../hosting/index.ts";
import { type ContainerInfo, type Docker, dockerAvailable, dockerCli, imageExists, inspectContainer, portHolder, portTakenMessage } from "../hosting/docker.ts";
import { hostingDir } from "../hosting/migrate.ts";
import { peekRunnerId } from "../hosting/identity.ts";
import { PROXY_IMAGE } from "../hosting/proxy.ts";
import { diagnoseRoute, isPrivateHost, sampleHost } from "@yard/shared/protocol";
import { loadPersistedConfig, updatePersistedConfig } from "../persist.ts";
import { arg, fail, say } from "./util.ts";

export const HOSTING_USAGE = `yard runner hosting — this runner's hosting (turned on and configured in its settings in Yard)

  yard runner hosting status          What the runner last reported: domain, TLS, proxy, ports, tunnel
  yard runner hosting doctor          DNS for <domain> and *.<domain>, the _yard-verify TXT record, Docker (and why it
                                      does not answer), what the running runner itself last saw, the proxy image,
                                      ports 80/443 and the container that holds them, a clash with a direct address,
                                      the edge tunnel
  yard runner hosting set [--listen <host:port>] [--cert <file> --key <file>] [--acme-email <email>]
                          [--dns-token-file <file>] [--web <url>] [--tunnel-port <port>]
                                      The parts that stay on this machine. Restart the runner to apply them.
                                      The listen address can also be set in the runner's Hosting settings in Yard;
                                      this machine's (or RUNNER_HOSTING_LISTEN) wins. --listen yard drops this
                                      machine's, so Yard's applies.

DNS: <domain> and *.<domain> → this machine, and _yard-verify.<domain> TXT "yard-verify=<token>" (the token is on the
runner's Hosting settings). dns-01 (a wildcard certificate) uses Cloudflare: --dns-token-file is a file (0600) with
an API token that may edit the zone's DNS.`;

/** A name resolves to these addresses (empty when it does not). */
async function lookup(name: string): Promise<string[]> {
	try {
		const { lookup: dns } = await import("node:dns/promises");
		return (await dns(name, { all: true })).map((a) => a.address).sort();
	} catch {
		return [];
	}
}

async function txt(name: string): Promise<string[]> {
	try {
		const { resolveTxt } = await import("node:dns/promises");
		return (await resolveTxt(name)).map((parts) => parts.join(""));
	} catch {
		return [];
	}
}

/** Whether something already listens on this port (binding it is refused). */
function portTaken(host: string, port: number): Promise<boolean> {
	return new Promise((done) => {
		const server = createServer();
		server.once("error", (err: NodeJS.ErrnoException) => done(err.code === "EADDRINUSE"));
		server.listen(port, host === "0.0.0.0" ? undefined : host, () => server.close(() => done(false)));
	});
}

const LISTEN_FROM = { env: "from RUNNER_HOSTING_LISTEN", machine: "from this machine's config.json", yard: "from the runner's Hosting settings in Yard", default: "the default" } as const;

const portOf = (listen: string) => Number(listen.slice(listen.lastIndexOf(":") + 1));
const hostOf = (listen: string) => listen.slice(0, listen.lastIndexOf(":")) || "0.0.0.0";

/** The direct address and hosting want the same port: without a proxy in front they cannot share it. */
export function hostingClash(config: Pick<RunnerConfig, "directListen" | "hosting">): string | null {
	if (!config.directListen) return null;
	if (portOf(config.directListen) !== portOf(config.hosting.listen)) return null;
	return `the direct address (${config.directListen}) and hosting (${config.hosting.listen}) both want port ${portOf(config.hosting.listen)}: move one (yard runner direct set --listen …, or yard runner hosting set --listen …)`;
}

/** Whether a `host:port` listen address is one that only this machine or its private networks reach. */
export const upstreamIsPrivate = (listen: string): boolean => {
	const host = listen.slice(0, listen.lastIndexOf(":"));
	return host !== "0.0.0.0" && host !== "::" && host !== "" && isPrivateHost(host);
};

/**
 * Behind another proxy (detected, or an address set that way): the upstream answers from inside that proxy's
 * container, and a sample host under the domain reaches this runner through it. Each failure is a plain sentence.
 */
/**
 * What a 502 from the front proxy most likely means, from what the doctor knows: the proxy is published on loopback
 * while the upstream it should have is a private address (the runner did not get RUNNER_HOSTING_LISTEN), else a
 * project network the proxy is not on. Null when neither explains it.
 */
export function hint502(o: { published: string | null; configuredUpstream: string | null; proxyName: string; missingNetworks: string[] }): string | null {
	if (o.published && isLoopback(o.published) && o.configuredUpstream && !isLoopback(o.configuredUpstream) && upstreamIsPrivate(o.configuredUpstream)) {
		return `the proxy is published on ${o.published.slice(0, o.published.lastIndexOf(":"))}; the runner did not receive RUNNER_HOSTING_LISTEN (${o.configuredUpstream}). Pass it under environment: in compose and restart the runner.`;
	}
	if (o.missingNetworks.length) return `the proxy is not on ${o.missingNetworks.join(", ")}: ${o.missingNetworks.map((n) => `docker network connect ${n} ${o.proxyName}`).join("; ")}`;
	return null;
}

export async function behindChecks(
	o: { listen: string; owner: { name: string; kind: string } | null; bridgeUpstream: string | null; domain: string | null; hint?: () => string | null; exec: (container: string, url: string) => Promise<boolean>; probe: (host: string) => Promise<{ addresses: string[]; response: { status: number; body: string } | { error: string } }> },
	say: (line: string) => void,
): Promise<boolean> {
	let ok = true;
	if (!upstreamIsPrivate(o.listen)) {
		say(`! the proxy listens on ${o.listen}: a runner behind another proxy should listen on the Docker bridge address (172.17.0.1) or a private one, not on a public one. Firewall it to the front proxy.`);
		ok = false;
	} else say(`✓ the upstream ${o.listen} is a loopback or private address`);
	if (o.owner?.kind === "container") {
		const loopback = o.listen.startsWith("127.") || o.listen.startsWith("localhost");
		const target = loopback && o.bridgeUpstream ? o.bridgeUpstream : o.listen;
		const reached = await o.exec(o.owner.name, `http://${target}/.well-known/yard-runner`);
		if (reached && !loopback) say(`✓ ${o.owner.name} reaches the upstream ${target}`);
		else if (reached) say(`! ${o.owner.name} reaches the runner on ${target} (the Docker bridge), but not on ${o.listen}: its 127.0.0.1 is its own. Use ${target} as the upstream in its config.`);
		else {
			say(`✗ ${o.owner.name} cannot reach the upstream ${target}: wrong address, the runner listening on 127.0.0.1 only (not reachable from a container: use the Docker bridge address), or a firewall in between.`);
			ok = false;
		}
	} else if (o.owner) say(`  ${o.owner.name} runs on the host: it reaches ${o.listen} directly.`);
	if (o.domain) {
		const host = sampleHost(o.domain);
		const got = await o.probe(host);
		const d = diagnoseRoute(o.domain, got);
		say(`${d.ok ? "✓" : "✗"} ${host}: ${d.message}${d.fix ? ` ${d.fix}` : ""}`);
		if ("status" in got.response && got.response.status === 502) {
			const why = o.hint?.();
			if (why) say(`  502 from the front proxy: ${why}`);
		}
		ok &&= d.ok;
	}
	return ok;
}

/** How a request from a container to the runner's upstream address went. */
export type UpstreamProbe = { kind: "ok"; status: number } | { kind: "server_error"; status: number } | { kind: "refused" } | { kind: "timeout" } | { kind: "error"; detail: string };

/**
 * Reads what `wget -S` printed. Any HTTP response below 500 (a 404 included) means the address is reachable from a
 * container; a 5xx, a refused connection and a timeout are failures, each its own kind.
 */
export function classifyProbe(r: { code: number; stdout: string; stderr: string }): UpstreamProbe {
	const text = `${r.stderr}\n${r.stdout}`;
	const m = [...text.matchAll(/HTTP\/\d(?:\.\d)?\s+(\d{3})/g)].at(-1);
	if (m) {
		const status = Number(m[1]);
		return status >= 500 ? { kind: "server_error", status } : { kind: "ok", status };
	}
	if (r.code === 124 || /timed out|timeout/i.test(text)) return { kind: "timeout" };
	if (/refused|connection reset|no route to host|unreachable/i.test(text)) return { kind: "refused" };
	return { kind: "error", detail: text.trim().split("\n").slice(-1)[0]?.slice(0, 200) || `exit ${r.code}` };
}

/** The doctor's line for a probe, with the hint for its failure. */
export function upstreamVerdict(p: UpstreamProbe, upstream: string): { ok: boolean; line: string } {
	if (p.kind === "ok") return { ok: true, line: `✓ a container reaches the upstream ${upstream} (HTTP ${p.status})` };
	const loop = upstream.startsWith("127.") ? ` ${upstream} is loopback: a container's 127.0.0.1 is its own. Bind the Docker bridge address instead (RUNNER_HOSTING_LISTEN=172.17.0.1:8443).` : "";
	if (p.kind === "refused") return { ok: false, line: `✗ a container is refused at ${upstream}: nothing listens there for it.${loop} Check the address and port, and that the proxy publishes it (docker ps), or a firewall in between.` };
	if (p.kind === "timeout") return { ok: false, line: `✗ a container timed out reaching ${upstream}.${loop} A firewall (ufw, the cloud's security group) usually drops the Docker bridge's traffic to this port: allow it.` };
	if (p.kind === "server_error") return { ok: false, line: `✗ ${upstream} answers ${p.status} to a container: the address is reached, but what answers is not working (the proxy up? yard runner hosting doctor shows its state).` };
	return { ok: false, line: `✗ the request from a container to ${upstream} failed: ${p.detail}` };
}

export interface FrontProxyInput {
	/** The proxy container, as the running runner reports it (`HostingState.proxyInfo`), or what the doctor derived. */
	info: { id: string | null; name: string; network: string | null; image: string; dataDir: string; adoptedLegacy: boolean };
	/** The address the running runner uses and where it came from (`LISTEN_FROM` text). */
	listen: { address: string | null; source: string };
	/** What `docker inspect` says the proxy publishes for its web port, `host:port`; null: not running. */
	published: string | null;
	/** This shell's `RUNNER_HOSTING_LISTEN`. */
	shellListen: string | null;
	domain: string | null;
	/** Other runners' proxies on this daemon with the domains they serve. */
	others: { name: string; domains: string[] }[];
}

const anyHost = (h: string) => ["", "0.0.0.0", "::", "[::]"].includes(h);
/** `host:port` of what Docker publishes against what the runner resolved: the same port, and the same host (any address matches any address). */
export function samePublish(published: string, listen: string): boolean {
	const [ph, pp] = [published.slice(0, published.lastIndexOf(":")), published.slice(published.lastIndexOf(":") + 1)];
	const [lh, lp] = [listen.slice(0, listen.lastIndexOf(":")), listen.slice(listen.lastIndexOf(":") + 1)];
	return pp === lp && (ph === lh || (anyHost(ph) && anyHost(lh)));
}

const isLoopback = (listen: string) => listen.startsWith("127.") || listen.startsWith("localhost") || listen.startsWith("[::1]");

/** The "front proxy" block, the mismatches, and what to put in the proxy in front. Lines and whether all is well. */
export function frontProxyLines(i: FrontProxyInput): { lines: string[]; ok: boolean } {
	const lines: string[] = [];
	let ok = true;
	lines.push("front proxy:");
	lines.push(`  container      ${i.info.name}`);
	lines.push(`  network        ${i.info.network ?? "(not reported yet)"}`);
	lines.push(`  image          ${i.info.image}`);
	lines.push(`  data directory ${i.info.dataDir}`);
	lines.push(`  runner id      ${i.info.id ?? "(not made yet: the runner writes runner-id on its first start)"}${i.info.adoptedLegacy ? " (took over a legacy yard-proxy)" : ""}`);
	lines.push(`  listen         ${i.listen.address ?? "(not reported yet)"} (${i.listen.source})`);
	lines.push(`  published      ${i.published ?? "the proxy is not running"} (docker inspect ${i.info.name})`);
	if (i.published && i.listen.address && !samePublish(i.published, i.listen.address)) {
		lines.push(`✗ the proxy is published on ${i.published} but the runner uses ${i.listen.address}: the runner recreates it within a retry cycle, or restart it (yard runner service restart).`);
		ok = false;
	}
	if (i.shellListen && i.listen.address && i.shellListen !== i.listen.address) {
		lines.push(`! this shell has RUNNER_HOSTING_LISTEN=${i.shellListen}, but the running runner uses ${i.listen.address}: the service (or the compose file) did not pass it on. Under environment: use RUNNER_HOSTING_LISTEN: '\${RUNNER_HOSTING_LISTEN:-127.0.0.1:8443}'.`);
		ok = false;
	}
	if (i.listen.address) {
		lines.push("what to put in your front proxy:");
		if (i.domain) {
			lines.push(`  domain    ${i.domain}, *.${i.domain}`);
			lines.push(`  upstream  http://${i.listen.address}`);
			if (isLoopback(i.listen.address)) lines.push("! that upstream is loopback: a front proxy in a container cannot reach it. Use the Docker bridge address (docker network inspect bridge, typically 172.17.0.1).");
		} else lines.push(`  upstream  http://${i.listen.address}  (no verified domain yet)`);
		const clash = i.domain ? i.others.filter((o) => o.domains.includes(i.domain!.toLowerCase())) : [];
		for (const o of clash) {
			lines.push(`! ${o.name} on this machine serves ${i.domain} too: two runners cannot share a domain (the front proxy would send each request to only one of them). Give each its own domain.`);
			ok = false;
		}
	}
	return { lines, ok };
}

/** The domains another runner's proxy serves, read from its `hosting.yml` (the runner's own names: `yard.<domain>`). */
export function domainsInHostingConfig(text: string): string[] {
	return [...new Set([...text.matchAll(/Host\(`yard\.([a-z0-9.-]+)`\)/gi)].map((m) => m[1]!.toLowerCase()))];
}

/** The other yard proxies on this Docker daemon and the domains they serve (those whose directory this shell can read). */
async function otherProxies(docker: Docker, own: string): Promise<{ name: string; domains: string[] }[]> {
	const ps = await docker.run(["ps", "-a", "--filter", "label=yard.hosting=1", "--format", "{{.Names}}"], { timeoutMs: 15_000 });
	if (ps.code !== 0) return [];
	const out: { name: string; domains: string[] }[] = [];
	for (const name of ps.stdout.split("\n").map((n) => n.trim()).filter((n) => n.startsWith("yard-proxy") && n !== own)) {
		const info: ContainerInfo | null = await inspectContainer(docker, name);
		const dynamic = info?.mounts.find((m) => m.destination === "/etc/traefik/dynamic");
		let domains: string[] = [];
		try {
			if (dynamic) domains = domainsInHostingConfig(readFileSync(`${dynamic.source}/hosting.yml`, "utf8"));
		} catch {
			// Not readable from here (another user's directory, or a path inside another container).
		}
		out.push({ name, domains });
	}
	return out;
}

export async function hostingCommand(config: RunnerConfig): Promise<number> {
	// `yard runner hosting <sub>` arrives here as `hosting <sub>` (main() takes `runner` out).
	const sub = process.argv[3];
	if (!sub || sub === "help" || sub === "--help") {
		say(HOSTING_USAGE);
		return 0;
	}
	const dir = hostingDir(config.dataDir);
	const snapshot = readSnapshot(dir);
	if (sub === "status") {
		say(
			JSON.stringify(
				{
					dataDir: dir,
					local: { ...config.hosting, dnsTokenFile: config.hosting.dnsTokenFile ? `${config.hosting.dnsTokenFile} (not shown)` : null },
					reported: snapshot ? { at: snapshot.at, enabled: snapshot.settings?.enabled ?? false, domain: snapshot.settings?.domain ?? null, tls: snapshot.settings?.tls ?? null, public: snapshot.settings?.public ?? null, edge: snapshot.settings?.edge?.domain ?? null, state: snapshot.state, tunnelError: snapshot.tunnelError } : "nothing yet: hosting was never configured on this runner",
				},
				null,
				2,
			),
		);
		return 0;
	}
	if (sub === "set") {
		const cert = arg("cert");
		const key = arg("key");
		const listen = arg("listen");
		const tokenFile = arg("dns-token-file");
		const tunnelPort = arg("tunnel-port");
		if (listen && listen !== "yard" && !/^([\w.-]+|\[[0-9a-f:]+\]):\d{1,5}$/i.test(listen)) {
			fail("--listen <host:port>, e.g. 0.0.0.0:443 (or --listen yard to use the address set in Yard)");
			return 1;
		}
		if (!!cert !== !!key) {
			fail("--cert and --key go together");
			return 1;
		}
		for (const file of [cert, key, tokenFile]) {
			if (file && !existsSync(file)) {
				fail(`no such file: ${file}`);
				return 1;
			}
		}
		if (tunnelPort && !/^\d{2,5}$/.test(tunnelPort)) {
			fail("--tunnel-port <port>");
			return 1;
		}
		const h = config.hosting;
		const saved = updatePersistedConfig(config.dataDir, {
			hosting: {
				// `yard` gives the address back to the runner's Hosting settings in Yard; a default is not saved as the machine's.
				listen: listen === "yard" ? undefined : (listen ?? loadPersistedConfig(config.dataDir)?.hosting?.listen),
				cert: cert && key ? resolve(cert) : (h.cert ?? undefined),
				key: cert && key ? resolve(key) : (h.key ?? undefined),
				acmeEmail: arg("acme-email") ?? h.acmeEmail ?? undefined,
				dnsTokenFile: tokenFile ? resolve(tokenFile) : (h.dnsTokenFile ?? undefined),
				webUrl: arg("web")?.replace(/\/$/, "") ?? h.webUrl ?? undefined,
				tunnelPort: tunnelPort ? Number(tunnelPort) : h.tunnelPort,
			},
		});
		say(`saved: ${JSON.stringify({ ...saved.hosting, dnsTokenFile: saved.hosting?.dnsTokenFile ? "(set)" : undefined })}`);
		say("Restart the runner (yard runner service restart) to apply it.");
		const clash = listen === "yard" ? null : hostingClash({ ...config, hosting: { ...config.hosting, listen: listen ?? config.hosting.listen } });
		if (clash) say(`! ${clash}`);
		return 0;
	}
	if (sub === "doctor") {
		let ok = true;
		const mark = (good: boolean, warn = false) => (good ? "✓" : warn ? "!" : "✗");
		const settings = snapshot?.settings ?? null;
		if (!settings?.enabled) say("! hosting is off on this runner (or it never connected since it was turned on): turn it on in the runner's settings in Yard");
		const domain = settings?.domain ?? null;
		if (domain) {
			const own = await lookup(domain);
			const probe = `doctor-${Math.random().toString(36).slice(2, 8)}.${domain}`;
			const wild = await lookup(probe);
			say(`${mark(own.length > 0)} ${domain} → ${own.join(", ") || "does not resolve"}`);
			const same = wild.length > 0 && wild.join() === own.join();
			say(`${mark(same)} *.${domain} (${probe}) → ${wild.join(", ") || "does not resolve"}${wild.length && !same ? ` (not the same as ${domain})` : ""}`);
			const records = await txt(`_yard-verify.${domain}`);
			const verify = records.find((r) => r.startsWith("yard-verify="));
			say(`${mark(!!verify)} _yard-verify.${domain} TXT ${verify ? `"${verify}"` : "is missing: copy it from the runner's Hosting settings"}`);
			ok &&= own.length > 0 && same && !!verify;
		} else if (settings?.enabled && !settings.public && !settings.edge) say("! no verified domain yet: apps get no URLs until Verify succeeds in the runner's Hosting settings (or Free subdomain is on)");
		const docker = dockerCli();
		let publishedNow: string | null = null;
		let proxyNameNow = "yard-proxy";
		let missingNow: string[] = [];
		const probe = await dockerAvailable(docker);
		const hasDocker = probe.ok;
		say(`${mark(hasDocker)} docker ${hasDocker ? "answers" : `is not available: ${probe.reason}. This runner cannot run apps`}`);
		ok &&= hasDocker;
		// The running runner's own view (this command is another process, and may see Docker differently).
		const seen = snapshot?.state ?? null;
		if (seen && settings?.enabled) {
			say(`${mark(seen.docker && seen.proxy !== "down", seen.proxy === "starting")} the runner last saw (${snapshot!.at}): docker ${seen.docker ? "answers" : `not available${seen.dockerReason ? ` (${seen.dockerReason})` : ""}`}, proxy ${seen.proxy}`);
			if (hasDocker && !seen.docker) say("! the runner last saw no Docker, and it answers here now: the runner retries by itself within 5 minutes (or restart it: yard runner service restart)");
			if (!hasDocker && seen.docker) say("! Docker answered for the runner and does not answer here: is this shell's user in the docker group, and is it the same Docker?");
			if (!settings.edge) ok &&= seen.docker && seen.proxy !== "down";
		}
		if (hasDocker) {
			say((await imageExists(docker, PROXY_IMAGE)) ? `✓ ${PROXY_IMAGE} is present` : `! ${PROXY_IMAGE} is not pulled yet; turning hosting on pulls it`);
			const runnerId = snapshot?.state.proxyInfo?.id ?? peekRunnerId(dir);
			const proxyName = snapshot?.state.proxyInfo?.name ?? (runnerId ? `yard-proxy-${runnerId}` : "yard-proxy");
			const proxy = await inspectContainer(docker, proxyName);
			say(`${mark(!!proxy?.running, !settings?.enabled)} ${proxyName} ${proxy?.running ? "is running" : "is not running"}`);
			// The running runner's own address (this shell may not have been given the same environment).
			const mine = hostingListen(config.hosting, settings?.listen);
			const reported = snapshot?.state.listen ?? null;
			const address = reported ?? mine.listen;
			const sourceText = snapshot?.state.listenFrom ? (snapshot.state.listenFrom === "auto" ? "chosen by the runner: another proxy holds :443" : LISTEN_FROM[snapshot.state.listenFrom]) : LISTEN_FROM[mine.from];
			const web = proxy?.published.find((p) => p.containerPort === 8000);
			const front = frontProxyLines({
				info: { id: runnerId, name: proxyName, network: snapshot?.state.proxyInfo?.network ?? (runnerId ? `yard-proxy-${runnerId}` : null), image: snapshot?.state.proxyInfo?.image ?? PROXY_IMAGE, dataDir: snapshot?.state.proxyInfo?.dataDir ?? `${dir}/proxy`, adoptedLegacy: snapshot?.state.proxyInfo?.adoptedLegacy ?? false },
				listen: { address: reported, source: sourceText },
				published: web ? `${web.host === "" ? "0.0.0.0" : web.host}:${web.port}` : null,
				shellListen: process.env.RUNNER_HOSTING_LISTEN?.trim() || null,
				domain: settings?.domain ?? null,
				others: await otherProxies(docker, proxyName),
			});
			for (const line of front.lines) say(line);
			ok &&= front.ok;
			publishedNow = web ? `${web.host === "" ? "0.0.0.0" : web.host}:${web.port}` : null;
			proxyNameNow = proxyName;
			// Project networks of this daemon that the proxy is not on: a 502 for the apps on them.
			const nets = await docker.run(["network", "ls", "--filter", "label=yard.hosting=1", "--format", "{{.Name}}"], { timeoutMs: 15_000 });
			const on = new Set(Object.keys(proxy?.ips ?? {}));
			missingNow = nets.code === 0 && proxy?.running ? nets.stdout.split("\n").map((n) => n.trim()).filter((n) => n.startsWith("yard-net-") && !on.has(n)) : [];
			if (reported) {
				// A request from a container, as the front proxy would make it: any HTTP answer below 500 counts.
				const r = await docker.run(["run", "--rm", "--network", "bridge", "--entrypoint", "wget", PROXY_IMAGE, "-S", "-q", "-O", "/dev/null", "-T", "5", `http://${reported}/.well-known/yard-runner`], { timeoutMs: 40_000 });
				const verdict = upstreamVerdict(classifyProbe(r), reported);
				say(verdict.line);
				ok &&= verdict.ok;
			}
			const ports = [address, ...(settings?.tls === "http01" ? [`${hostOf(address)}:80`] : [])];
			for (const listen of ports) {
				// Another container that publishes the port is named (Coolify's or another proxy); else a bind says whether a process holds it.
				const holder = await portHolder(docker, hostOf(listen), portOf(listen), proxyName);
				if (holder) {
					say(`✗ ${portTakenMessage(portOf(listen), holder)}`);
					ok = false;
					continue;
				}
				// From inside a container a bind says nothing about the host's ports: only containers were checked.
				if (inContainer()) {
					say(`${mark(true, !proxy?.running)} port ${portOf(listen)} ${proxy?.running ? "is the proxy's" : "is not published by another container (a process on the host itself is not seen from this container)"}`);
					continue;
				}
				const taken = await portTaken(hostOf(listen), portOf(listen));
				// Taken by the proxy itself is as it should be.
				say(`${mark(!taken || !!proxy?.running)} port ${portOf(listen)} ${taken ? (proxy?.running ? "is the proxy's" : "is taken by something else on this machine") : "is free"}`);
				ok &&= !taken || !!proxy?.running;
			}
		}
		const behind = snapshot?.state.behindProxy ?? null;
		if (settings?.enabled && (behind || (snapshot?.state.listen && settings.tls === "off" && upstreamIsPrivate(snapshot.state.listen)))) {
			say(behind ? `  behind another proxy: ${behind.reason}` : "  behind another proxy (TLS off on a private address)");
			const listen = snapshot!.state.listen ?? config.hosting.listen;
			ok &&= await behindChecks(
				{
					listen,
					owner: behind ? { name: behind.owner, kind: behind.ownerKind } : null,
					bridgeUpstream: behind?.bridgeUpstream ?? null,
					domain: settings.domain,
					hint: () => hint502({ published: publishedNow, configuredUpstream: process.env.RUNNER_HOSTING_LISTEN?.trim() || listen, proxyName: proxyNameNow, missingNetworks: missingNow }),
					exec: async (container, url) => {
						if (!hasDocker) return false;
						// The proxy's image has wget (busybox) or curl; each URL is its own argv element.
						for (const tool of [["wget", "-q", "-O", "-", "-T", "5"], ["curl", "-fsS", "-m", "5"]]) {
							const r = await docker.run(["exec", container, ...tool, url], { timeoutMs: 15_000 });
							if (r.code === 0) return true;
						}
						return false;
					},
					probe: async (host) => {
						const addresses = await lookup(host);
						if (!addresses.length) return { addresses, response: { error: "no address" } };
						try {
							const res = await fetch(`https://${host}/.well-known/yard-runner`, { signal: AbortSignal.timeout(8_000), redirect: "manual" });
							return { addresses, response: { status: res.status, body: (await res.text()).slice(0, 500) } };
						} catch (err) {
							const e = err as { code?: string; message?: string };
							return { addresses, response: { error: `${e.code ?? ""} ${e.message ?? String(err)}`.trim() } };
						}
					},
				},
				say,
			);
		}
		const clash = hostingClash(config);
		if (clash) {
			say(`✗ ${clash}`);
			ok = false;
		}
		say(settings?.tls === "off" ? "! tls off: put an https proxy (or tunnel) in front of this port" : settings ? `✓ tls ${settings.tls}${settings.tls === "manual" ? ` with ${config.hosting.cert ?? "no certificate file (yard runner hosting set --cert … --key …)"}` : ""}` : "");
		if (settings?.tls === "dns01" && !config.hosting.dnsTokenFile) {
			say("✗ dns-01 needs a Cloudflare token file: yard runner hosting set --dns-token-file <file>");
			ok = false;
		}
		if (settings?.public) {
			const tunnel = snapshot?.state.tunnel ?? "off";
			if (settings.public.mode === "tunnel") {
				say(`${mark(tunnel === "connected")} tunnel to the edge (${settings.public.edgeDomain}): ${tunnel}${snapshot?.tunnelError ? ` (${snapshot.tunnelError})` : ""}`);
				ok &&= tunnel === "connected";
			} else say(`${mark(!!snapshot?.state.fingerprint)} proxy mode: the edge pins ${snapshot?.state.fingerprint ?? "no certificate yet"}`);
		}
		if (snapshot?.state.lastError) say(`✗ last error: ${snapshot.state.lastError}`);
		return ok ? 0 : 1;
	}
	fail(`unknown: yard runner hosting ${sub}`);
	say(HOSTING_USAGE);
	return 1;
}
