/**
 * `yard runner hosting …` (docs/hosting.md): hosting is a runner feature turned
 * on in the runner's settings in Yard; here are only the parts that stay on
 * this machine, what the runner last reported, and a doctor.
 */
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { hostingListen, type RunnerConfig } from "../config.ts";
import { inContainer, readOwnContainerId } from "../data-dir-mount.ts";
import { readSnapshot } from "../hosting/index.ts";
import { dockerAvailable, dockerCli, hostProcessOn, imageExists, inspectContainer, portHolder, portTakenMessage } from "../hosting/docker.ts";
import { applyProposal, StaleProposalError } from "../hosting/doctor-apply.ts";
import { canWriteDir, lookupAddresses, probeRoute, readFirewall } from "../hosting/doctor-env.ts";
import { type DoctorEnv, runDoctor } from "../hosting/doctor.ts";
import { hostingDir } from "../hosting/migrate.ts";
import { peekRunnerId } from "../hosting/identity.ts";
import { PROXY_IMAGE } from "../hosting/proxy.ts";
import type { HostingDoctorReport } from "@yard/shared/protocol";
import { loadPersistedConfig, updatePersistedConfig } from "../persist.ts";
import { arg, fail, has, say } from "./util.ts";

export const HOSTING_USAGE = `yard runner hosting — this runner's hosting (turned on and configured in its settings in Yard)

  yard runner hosting status          What the runner last reported: domain, TLS, proxy, ports, tunnel
  yard runner hosting doctor [--json] [--apply]
  yard hosting doctor [--json] [--apply]
                                      First the deployment mode found (who holds 80/443, host or container, which
                                      proxy), then a checklist (✓ ok, ! warn, ✗ fail, - skipped) and a proposed fix as
                                      a diff. Read only: --apply writes the proposal after printing it. --json prints
                                      the report. Also: DNS for <domain> and *.<domain>, the _yard-verify TXT record, Docker (and why it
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

const MARK = { ok: "✓", warn: "!", fail: "✗", skipped: "-" } as const;

/** The report as lines: the mode first, then the checklist, then the proposal as a diff and the manual steps. */
export function formatDoctorReport(report: HostingDoctorReport): string[] {
	const lines = [`Mode: ${report.mode} — ${report.modeSummary}`, ""];
	for (const c of report.checks) lines.push(`${MARK[c.status]} ${c.title}: ${c.reason}`);
	if (report.proposal) {
		lines.push("", `Proposed change: ${report.proposal.summary}`, "", report.proposal.unifiedDiff.trimEnd());
		if (report.proposal.manual.length) lines.push("", "By hand:", ...report.proposal.manual.map((m) => `  - ${m.replace(/\n/g, "\n    ")}`));
		lines.push("", report.proposal.applicable ? "Nothing is changed until you run it with --apply (or click Apply in the runner's Hosting settings)." : "This cannot be applied from here: make the changes above by hand.");
	}
	return lines;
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
		const json = has("json");
		const apply = has("apply");
		const docker = dockerCli();
		const settings = snapshot?.settings ?? null;
		const chosen = hostingListen(config.hosting, settings?.listen);
		let listen = snapshot?.state.listen ?? chosen.listen;
		// This runner's own proxy container: named after its runner id (the legacy `yard-proxy` before one is made).
		const ownProxyName = snapshot?.state.proxyInfo?.name ?? (peekRunnerId(dir) ? `yard-proxy-${peekRunnerId(dir)}` : "yard-proxy");
		const env: DoctorEnv = {
			docker,
			dockerProbe: () => dockerAvailable(docker),
			inContainer: () => (inContainer() ? { id: readOwnContainerId() } : null),
			hostProcess: hostProcessOn,
			canWrite: canWriteDir,
			firewall: readFirewall,
			probe: (host) => probeRoute(host),
			hosting: () => ({ enabled: !!settings?.enabled, domain: settings?.domain ?? null, tls: settings?.tls ?? "off", listen, listenFrom: (snapshot?.state.listenFrom === "auto" ? "default" : snapshot?.state.listenFrom) ?? chosen.from, ownProxy: ownProxyName }),
		};
		let doctor = (await runDoctor(env)).report;
		const out: string[] = [];
		if (apply) {
			if (!doctor.proposal) out.push("Nothing to apply: the doctor has no change to propose.");
			else if (!doctor.proposal.applicable) out.push("The proposal cannot be applied from here; the steps are listed above.");
			else {
				try {
					const done = await applyProposal(env, doctor.proposal.id, {
						setListen: (l) => {
							const saved = loadPersistedConfig(config.dataDir)?.hosting ?? {};
							updatePersistedConfig(config.dataDir, { hosting: { ...saved, listen: l } });
							listen = l;
						},
					});
					out.push(...done.applied.map((a) => `applied: ${a}`), "Restart the runner (yard runner service restart) so it listens there, then run the doctor again to test the route.");
					doctor = done.report;
				} catch (err) {
					if (!(err instanceof StaleProposalError)) throw err;
					out.push(`✗ ${err.message}`);
				}
			}
		}
		if (json) {
			say(JSON.stringify(doctor, null, 2));
		} else {
			for (const l of formatDoctorReport(doctor)) say(l);
			for (const l of out) say(l);
			say("");
		}
		let ok = !doctor.checks.some((c) => c.status === "fail");
		const lines: string[] = [];
		const say2 = (l: string) => void lines.push(l);
		const mark = (good: boolean, warn = false) => (good ? "✓" : warn ? "!" : "✗");
		if (!settings?.enabled) say2("! hosting is off on this runner (or it never connected since it was turned on): turn it on in the runner's settings in Yard");
		const domain = settings?.domain ?? null;
		if (domain) {
			const own = await lookup(domain);
			const probe = `doctor-${Math.random().toString(36).slice(2, 8)}.${domain}`;
			const wild = await lookup(probe);
			say2(`${mark(own.length > 0)} ${domain} → ${own.join(", ") || "does not resolve"}`);
			const same = wild.length > 0 && wild.join() === own.join();
			say2(`${mark(same)} *.${domain} (${probe}) → ${wild.join(", ") || "does not resolve"}${wild.length && !same ? ` (not the same as ${domain})` : ""}`);
			const records = await txt(`_yard-verify.${domain}`);
			const verify = records.find((r) => r.startsWith("yard-verify="));
			say2(`${mark(!!verify)} _yard-verify.${domain} TXT ${verify ? `"${verify}"` : "is missing: copy it from the runner's Hosting settings"}`);
			ok &&= own.length > 0 && same && !!verify;
		} else if (settings?.enabled && !settings.public && !settings.edge) say2("! no verified domain yet: apps get no URLs until Verify succeeds in the runner's Hosting settings (or Free subdomain is on)");
		const probe = await dockerAvailable(docker);
		const hasDocker = probe.ok;
		say2(`${mark(hasDocker)} docker ${hasDocker ? "answers" : `is not available: ${probe.reason}. This runner cannot run apps`}`);
		ok &&= hasDocker;
		// The running runner's own view (this command is another process, and may see Docker differently).
		const seen = snapshot?.state ?? null;
		if (seen && settings?.enabled) {
			say2(`${mark(seen.docker && seen.proxy !== "down", seen.proxy === "starting")} the runner last saw (${snapshot!.at}): docker ${seen.docker ? "answers" : `not available${seen.dockerReason ? ` (${seen.dockerReason})` : ""}`}, proxy ${seen.proxy}`);
			if (hasDocker && !seen.docker) say2("! the runner last saw no Docker, and it answers here now: the runner retries by itself within 5 minutes (or restart it: yard runner service restart)");
			if (!hasDocker && seen.docker) say2("! Docker answered for the runner and does not answer here: is this shell's user in the docker group, and is it the same Docker?");
			if (!settings.edge) ok &&= seen.docker && seen.proxy !== "down";
		}
		if (hasDocker) {
			say2((await imageExists(docker, PROXY_IMAGE)) ? `✓ ${PROXY_IMAGE} is present` : `! ${PROXY_IMAGE} is not pulled yet; turning hosting on pulls it`);
			const proxyName = snapshot?.state.proxyInfo?.name ?? (peekRunnerId(dir) ? `yard-proxy-${peekRunnerId(dir)}` : "yard-proxy");
			const proxy = await inspectContainer(docker, proxyName);
			say2(`${mark(!!proxy?.running, !settings?.enabled)} ${proxyName} ${proxy?.running ? "is running" : "is not running"}`);
			const { listen: address, from } = hostingListen(config.hosting, settings?.listen);
			say2(`  the proxy listens on ${address} (${LISTEN_FROM[from]})`);
			const ports = [address, ...(settings?.tls === "http01" ? [`${hostOf(address)}:80`] : [])];
			for (const listen of ports) {
				// Another container that publishes the port is named (Coolify's or another proxy); else a bind says whether a process holds it.
				const holder = await portHolder(docker, hostOf(listen), portOf(listen), proxyName);
				if (holder) {
					say2(`✗ ${portTakenMessage(portOf(listen), holder)}`);
					ok = false;
					continue;
				}
				// From inside a container a bind says nothing about the host's ports: only containers were checked.
				if (inContainer()) {
					say2(`${mark(true, !proxy?.running)} port ${portOf(listen)} ${proxy?.running ? "is the proxy's" : "is not published by another container (a process on the host itself is not seen from this container)"}`);
					continue;
				}
				const taken = await portTaken(hostOf(listen), portOf(listen));
				// Taken by the proxy itself is as it should be.
				say2(`${mark(!taken || !!proxy?.running)} port ${portOf(listen)} ${taken ? (proxy?.running ? "is the proxy's" : "is taken by something else on this machine") : "is free"}`);
				ok &&= !taken || !!proxy?.running;
			}
		}
		const clash = hostingClash(config);
		if (clash) {
			say2(`✗ ${clash}`);
			ok = false;
		}
		say2(settings?.tls === "off" ? "! tls off: put an https proxy (or tunnel) in front of this port" : settings ? `✓ tls ${settings.tls}${settings.tls === "manual" ? ` with ${config.hosting.cert ?? "no certificate file (yard runner hosting set --cert … --key …)"}` : ""}` : "");
		if (settings?.tls === "dns01" && !config.hosting.dnsTokenFile) {
			say2("✗ dns-01 needs a Cloudflare token file: yard runner hosting set --dns-token-file <file>");
			ok = false;
		}
		if (settings?.public) {
			const tunnel = snapshot?.state.tunnel ?? "off";
			if (settings.public.mode === "tunnel") {
				say2(`${mark(tunnel === "connected")} tunnel to the edge (${settings.public.edgeDomain}): ${tunnel}${snapshot?.tunnelError ? ` (${snapshot.tunnelError})` : ""}`);
				ok &&= tunnel === "connected";
			} else say2(`${mark(!!snapshot?.state.fingerprint)} proxy mode: the edge pins ${snapshot?.state.fingerprint ?? "no certificate yet"}`);
		}
		if (snapshot?.state.lastError) say2(`✗ last error: ${snapshot.state.lastError}`);
		if (!json) for (const l of lines.filter(Boolean)) say(l);
		return ok ? 0 : 1;
	}
	fail(`unknown: yard runner hosting ${sub}`);
	say(HOSTING_USAGE);
	return 1;
}
