/**
 * The hosting doctor (docs/public/install/behind-proxy.md): read only. It works out what deployment mode this runner
 * is in, checks whether the proxy in front can reach the runner's listen address, and proposes a change as a diff.
 * It writes nothing and imports nothing that writes: the only commands it runs are `ps`, `container inspect`,
 * `network ls`, `network inspect`, `version` and `exec … wget|curl` (a GET to the runner's own `/.well-known/yard-runner`). The
 * change itself is `doctor-apply.ts`, on request. Everything outside is injected (`DoctorEnv`) so tests fake it.
 */
import { createHash } from "node:crypto";
import {
	behindConfig,
	BehindConfigError,
	diagnoseRoute,
	type HostingDoctorChange,
	type HostingDoctorCheck,
	type HostingDoctorMode,
	type HostingDoctorProposal,
	type HostingDoctorReport,
	isPrivateHost,
	type ProxyFlavor,
	type RouteProbe,
	sampleHost,
} from "@yard/shared/protocol";
import { type ContainerInfo, type Docker, type DockerProbe, inspectContainer, portOwner, type PortOwner } from "./docker.ts";
import { unifiedDiff } from "./doctor-diff.ts";
import { type NetworkPool, networkPool, poolUsage, usedSubnets } from "../net-pool.ts";

export interface DoctorEnv {
	docker: Docker;
	/** `docker version` answered (the same probe the runner uses). */
	dockerProbe: () => Promise<DockerProbe>;
	/** This process is itself in a container, and its id there (null: unknown). */
	inContainer: () => { id: string | null } | null;
	/** Names the host process that listens on `host:port` (`ss`). */
	hostProcess: (host: string, port: number) => Promise<string | null>;
	/** Whether the runner can write into this directory (a stat, never a write). */
	canWrite: (dir: string) => boolean;
	/** `ufw status` / `iptables -S DOCKER-USER` when readable without privilege. */
	firewall: () => Promise<{ status: "ok" | "warn" | "skipped"; reason: string }>;
	/** One request to a sample host through the proxy, as a visitor would make it (from this machine). */
	probe: (host: string) => Promise<RouteProbe>;
	/** The range networks get their subnets from; the runner's own (`RUNNER_NETWORK_POOL`) when not given. */
	networkPool?: NetworkPool;
	/** The host's routes; read from `/proc/net/route` when not given. */
	routes?: string[];
	/** The hosting in effect now. */
	hosting: () => { enabled: boolean; domain: string | null; tls: string; listen: string; listenFrom: "env" | "machine" | "yard" | "default"; ownProxy: string };
}

const PROXY_DIR_PATTERNS = [/\/traefik\/dynamic$/, /\/etc\/traefik\/dynamic$/, /\/data\/coolify\/proxy\/dynamic$/, /^\/etc\/caddy$/, /^\/etc\/nginx\/conf\.d$/];
const portOf = (listen: string) => Number(listen.slice(listen.lastIndexOf(":") + 1));
const hostOf = (listen: string) => listen.slice(0, listen.lastIndexOf(":")).replace(/^\[|\]$/g, "") || "0.0.0.0";
const isLoopback = (host: string) => host === "localhost" || host === "::1" || host.startsWith("127.");
const isAny = (host: string) => host === "0.0.0.0" || host === "::" || host === "";

export interface ProposalPlan {
	listen: string | null;
	routeFile: { path: string; dir: string; text: string } | null;
}

/** The state `doctor-apply.ts` needs to carry out the proposal with this id, rebuilt from a fresh run. */
export interface DoctorRun {
	report: HostingDoctorReport;
	plan: ProposalPlan;
}

const proposalId = (changes: HostingDoctorChange[]) => createHash("sha256").update(JSON.stringify(changes)).digest("hex").slice(0, 16);

/** Which flavor of generated route file fits a proxy, by its name and labels; null: not known. */
function flavorOf(name: string, info: ContainerInfo | null): ProxyFlavor | null {
	const hay = `${name} ${info?.image ?? ""}`.toLowerCase();
	if (/traefik|coolify/.test(hay)) return "traefik";
	if (/nginx/.test(hay)) return "nginx";
	if (/caddy/.test(hay)) return "caddy";
	return null;
}

export async function runDoctor(env: DoctorEnv): Promise<DoctorRun> {
	const checks: HostingDoctorCheck[] = [];
	const skipped: { check: string; why: string }[] = [];
	const add = (id: string, status: HostingDoctorCheck["status"], title: string, reason: string) => {
		checks.push({ id, status, title, reason });
		if (status === "skipped") skipped.push({ check: id, why: reason });
	};
	const h = env.hosting();
	const port = portOf(h.listen);
	const listenHost = hostOf(h.listen);
	const self = env.inContainer();
	const docker = await env.dockerProbe();
	const where = self ? "runner runs in a container" : "runner runs directly on the host";

	// 1. Who holds 80/443 (80 only for HTTP-01). The runner's own proxy container is not "another" holder.
	const wanted = [443, ...(h.tls === "http01" ? [80] : [])];
	let owner: PortOwner | null = null;
	let heldPort = 443;
	for (const p of wanted) {
		const found = await portOwner(env.docker, "0.0.0.0", p, h.ownProxy, env.hostProcess);
		if (found) {
			owner = found;
			heldPort = p;
			break;
		}
	}
	const ownerName = owner ? (owner.kind === "unknown" ? "a container or process that could not be named" : owner.name) : null;
	add("port-holder", "ok", `Port ${wanted.join("/")} holder`, owner ? `${ownerName} holds ${heldPort}${owner.kind === "container" ? " (a container)" : owner.kind === "process" ? " (a process on this host)" : ""}.` : `nothing else holds ${wanted.join("/")}.`);

	// 2. Is the holder a container, and which one.
	let info: ContainerInfo | null = null;
	if (owner?.kind === "container") {
		if (docker.ok) {
			info = await inspectContainer(env.docker, owner.name);
			add("holder-container", info ? "ok" : "warn", "Holder is a container", info ? `${owner.name} (${info.image ?? "image unknown"}), ${info.running ? "running" : info.status}.` : `${owner.name} is listed but could not be inspected.`);
		} else add("holder-container", "skipped", "Holder is a container", `${owner.name} publishes the port, but its details need Docker: ${docker.reason}.`);
	} else if (owner?.kind === "unknown") {
		add("holder-container", "skipped", "Holder is a container", docker.ok ? "the listener is Docker's own proxy but no container name matched." : `a listener that is probably a container; naming it needs Docker: ${docker.reason}.`);
	} else if (!docker.ok && !owner) {
		add("holder-container", "skipped", "Holder is a container", `containers cannot be listed: ${docker.reason}.`);
	}

	// Mode, from what was found.
	const coolify = !!owner && owner.kind === "container" && (owner.name === "coolify-proxy" || (info !== null && Object.keys(info.labels).some((k) => k === "coolify.managed")));
	const proxyInContainer = owner?.kind === "container" || (owner?.kind === "unknown" && !!self);
	let mode: HostingDoctorMode;
	if (coolify) mode = "coolify";
	else if (owner?.kind === "container") mode = self ? "container" : "host-proxy";
	else if (owner?.kind === "process") mode = "host-proxy";
	else if (owner) mode = self ? "container" : "host-proxy";
	else if (isLoopback(listenHost) || isPrivateHost(listenHost)) mode = self ? "container" : "host-direct";
	else mode = "standalone";
	let modeSummary: string;
	if (mode === "standalone") modeSummary = `${where}; nothing else holds ${wanted.join("/")}: the computer serves TLS itself and no proxy setup is needed`;
	else if (!owner) modeSummary = `${where}; it listens on ${h.listen} and no proxy was found on ${wanted.join("/")} on this machine`;
	else modeSummary = `${where}; proxy is ${ownerName}${coolify ? " (Coolify)" : ""} on ${heldPort}`;

	// The runner's own listen address.
	const privateListen = isLoopback(listenHost) || (!isAny(listenHost) && isPrivateHost(listenHost));
	if (mode === "standalone") add("listen", "ok", "Listen address", `the computer listens on ${h.listen} and serves visitors itself.`);
	else if (!privateListen) add("listen", "warn", "Listen address", `${h.listen} is public: behind another proxy, listen on 127.0.0.1 or a private address and firewall it to the proxy.`);
	else add("listen", "ok", "Listen address", `${h.listen} is a loopback or private address.`);

	// 3. Networks of the proxy container.
	let gateways: { network: string; gateway: string }[] = [];
	let proxyNetworks: ContainerInfo["networks"] = [];
	let hostNetwork = false;
	if (proxyInContainer && info) {
		proxyNetworks = info.networks;
		hostNetwork = proxyNetworks.some((n) => n.name === "host");
		gateways = proxyNetworks.filter((n) => n.gateway && n.name !== "host").map((n) => ({ network: n.name, gateway: n.gateway! }));
		add("proxy-networks", proxyNetworks.length ? "ok" : "warn", "Proxy networks", proxyNetworks.length ? proxyNetworks.map((n) => `${n.name}${n.gateway ? ` (gateway ${n.gateway})` : ""}`).join(", ") : `${info.status}: no network found.`);
	} else if (proxyInContainer) {
		add("proxy-networks", "skipped", "Proxy networks", docker.ok ? "the proxy container could not be inspected." : `needs Docker: ${docker.reason}.`);
	}

	// 4./5. The address the proxy can reach the host on, and whether the runner's listen address is reachable from there.
	let proposedListen: string | null = null;
	let upstreamAfter: string | null = null;
	let reachableFail = false;
	let reachCause: string | null = null;
	const preferred = (): { network: string; gateway: string } | null => gateways.find((g) => g.network === "coolify") ?? gateways.find((g) => g.network !== "bridge") ?? gateways[0] ?? null;
	if (proxyInContainer && info) {
		const selfInfo = self?.id && docker.ok ? await inspectContainer(env.docker, self.id) : null;
		const shared = selfInfo ? proxyNetworks.filter((n) => selfInfo.networks.some((s) => s.name === n.name && n.name !== "bridge")) : [];
		if (self) {
			if (shared.length) add("reachability", "ok", "Proxy reaches the computer", `the computer and ${ownerName} share the network ${shared[0]!.name}: it is reached by container name or IP, no host address is needed.`);
			else if (selfInfo) {
				add("reachability", "fail", "Proxy reaches the computer", `the computer's container and ${ownerName} share no network: connect them to one network, or publish the computer's port.`);
				reachableFail = true;
				reachCause = `the computer's container and ${ownerName} share no network`;
			} else add("reachability", "skipped", "Proxy reaches the computer", "the computer's own container could not be inspected.");
		} else if (hostNetwork) {
			add("upstream-address", "ok", "Address the proxy reaches the host on", `${ownerName} is on the host network: it reaches 127.0.0.1 directly.`);
			add("reachability", "ok", "Proxy reaches the computer", `${ownerName} shares the host's network; ${h.listen} is reachable.`);
		} else if (!gateways.length) {
			add("upstream-address", "warn", "Address the proxy reaches the host on", `${ownerName} has no network with a gateway.`);
			add("reachability", "skipped", "Proxy reaches the computer", "no gateway to compare the listen address with.");
		} else {
			const pref = preferred()!;
			add("upstream-address", "ok", "Address the proxy reaches the host on", gateways.length === 1 ? `${pref.gateway} (gateway of ${pref.network}).` : `${pref.gateway} (gateway of ${pref.network}); the proxy is also on ${gateways.filter((g) => g !== pref).map((g) => `${g.network} ${g.gateway}`).join(", ")}.`);
			const onGateway = gateways.find((g) => g.gateway === listenHost);
			if (isLoopback(listenHost)) {
				add("reachability", "fail", "Proxy reaches the computer", `${ownerName} is in a container: its 127.0.0.1 is its own, so it cannot reach the computer on ${h.listen}.`);
				reachableFail = true;
				reachCause = `proxy ${ownerName} is on network ${pref.network}; runner listens on ${h.listen}`;
				proposedListen = `${pref.gateway}:${port}`;
			} else if (isAny(listenHost) || onGateway) add("reachability", "ok", "Proxy reaches the computer", onGateway ? `${h.listen} is the gateway of ${onGateway.network}, a network ${ownerName} is on.` : `${h.listen} accepts connections from every network ${ownerName} is on.`);
			else {
				add("reachability", "fail", "Proxy reaches the computer", `${h.listen} is not on any network ${ownerName} is on (${gateways.map((g) => `${g.network} ${g.gateway}`).join(", ")}).`);
				reachableFail = true;
				reachCause = `proxy ${ownerName} is on network ${pref.network}; runner listens on ${h.listen}`;
				proposedListen = `${pref.gateway}:${port}`;
			}
			if (proposedListen) upstreamAfter = proposedListen;
		}
	} else if (owner?.kind === "process") {
		add("reachability", privateListen || isAny(listenHost) ? "ok" : "warn", "Proxy reaches the computer", `${ownerName} runs on the host: it reaches ${h.listen} directly.`);
	} else if (owner?.kind === "unknown" && !docker.ok) {
		add("reachability", "skipped", "Proxy reaches the computer", `cannot tell where the proxy runs without Docker: ${docker.reason}.`);
	}

	// Confirmation by exec, where Docker is reachable: the current address, and the proposed one.
	if (proxyInContainer && info?.running && docker.ok && !self) {
		const tries = [h.listen, ...(proposedListen ? [proposedListen] : [])].filter((a) => !isAny(hostOf(a)));
		const results: string[] = [];
		for (const target of tries) {
			let ok = false;
			for (const tool of [["wget", "-q", "-O", "-", "-T", "5"], ["curl", "-fsS", "-m", "5"]]) {
				const r = await env.docker.run(["exec", owner!.name, ...tool, `http://${target}/.well-known/yard-runner`], { timeoutMs: 15_000 });
				if (r.code === 0) {
					ok = true;
					break;
				}
			}
			results.push(`${target}: ${ok ? "answers" : "no answer"}`);
		}
		const current = results[0]?.endsWith("answers") ?? false;
		add("exec", current || !reachableFail ? "ok" : "warn", "Request from inside the proxy", `${results.join("; ")}${proposedListen ? " (the proposed address answers only once the computer listens there)" : ""}.`);
	} else if (proxyInContainer && !docker.ok) {
		add("exec", "skipped", "Request from inside the proxy", `needs Docker: ${docker.reason}.`);
	}

	// Dynamic-config directory, from the proxy's bind mounts.
	let dynamic: { source: string; destination: string } | null = null;
	if (proxyInContainer) {
		if (info) {
			const m = info.mounts.find((x) => x.source && PROXY_DIR_PATTERNS.some((re) => re.test(x.destination)));
			dynamic = m ? { source: m.source, destination: m.destination } : null;
			add("dynamic-dir", dynamic ? (env.canWrite(dynamic.source) ? "ok" : "warn") : "warn", "Proxy's dynamic config directory", dynamic ? `${dynamic.destination} in the proxy is ${dynamic.source} on the host${env.canWrite(dynamic.source) ? "" : " (the computer cannot write there: paste the file yourself)"}.` : "no bind mount that looks like a dynamic config directory: paste the file where your proxy reads dynamic files.");
		} else add("dynamic-dir", "skipped", "Proxy's dynamic config directory", docker.ok ? "the proxy container could not be inspected." : `needs Docker: ${docker.reason}; paste the file where your proxy reads dynamic files.`);
	}

	// Firewall, read only.
	if (mode !== "standalone") {
		const fw = await env.firewall();
		add("firewall", fw.status, "Firewall", fw.reason);
	}

	// Wildcard route end to end: the same probe and words as Test route.
	let route: HostingDoctorReport["route"] = null;
	if (h.enabled && h.domain && mode !== "standalone") {
		const host = sampleHost(h.domain);
		const d = diagnoseRoute(h.domain, await env.probe(host), reachCause ? { cause: reachCause, doctorHint: "Apply the doctor's proposal, then test the route again." } : null);
		route = { ok: d.ok, cause: d.cause, host, message: d.message, fix: d.fix };
		add("route", d.ok ? "ok" : "fail", "Wildcard route end to end", `${host}: ${d.message}`);
	}

	// Addresses for project networks: each takes a subnet of the pool (`net-pool.ts`). Only `network ls` and `inspect`.
	const pool = env.networkPool ?? networkPool();
	if (!docker.ok) add("network-pool", "skipped", "Addresses for app networks", `needs Docker: ${docker.reason}.`);
	else if (pool === "docker") {
		const { networks } = await usedSubnets((args) => env.docker.run(args));
		add("network-pool", "warn", "Addresses for app networks", `RUNNER_NETWORK_POOL=docker: networks take Docker's default pools, about 31 per machine (${networks} networks now). Unset it to give each a /24 of 10.213.0.0/16.`);
	} else {
		const u = await poolUsage((args) => env.docker.run(args), pool, env.routes);
		const share = u.used / u.size;
		add("network-pool", share > 0.8 ? "warn" : "ok", "Addresses for app networks", `${u.used} of ${u.size} subnets of ${pool.cidr} in use (/${pool.prefix} each)${share > 0.8 ? ": stop apps of finished projects, or widen RUNNER_NETWORK_POOL" : ""}.`);
	}

	// Proposal: only when a better listen address or upstream was found.
	let proposal: HostingDoctorProposal | null = null;
	const plan: ProposalPlan = { listen: null, routeFile: null };
	if (proposedListen) {
		const changes: HostingDoctorChange[] = [{ kind: "listen", target: "the computer's listen address (Hosting settings)", before: h.listen, after: proposedListen }];
		const manual: string[] = [];
		const flavor = flavorOf(owner!.name, info);
		const domains = h.domain ? [h.domain] : [];
		let text: string | null = null;
		let current: string | null = null;
		if (flavor && domains.length) {
			try {
				current = behindConfig(flavor, domains.map((domain) => ({ domain, upstream: h.listen }))).text;
				text = behindConfig(flavor, domains.map((domain) => ({ domain, upstream: proposedListen! }))).text;
			} catch (err) {
				if (!(err instanceof BehindConfigError)) throw err;
			}
		}
		const file = flavor === "traefik" ? "yard.yaml" : flavor === "nginx" ? "yard.conf" : null;
		if (text && file && dynamic) {
			const target = `${dynamic.source.replace(/\/$/, "")}/${file}`;
			changes.push({ kind: "route-file", target, before: current, after: text });
			if (env.canWrite(dynamic.source)) plan.routeFile = { path: target, dir: dynamic.source, text };
			else manual.push(`Paste the route file below into ${dynamic.destination} (${target} on the host).`);
		} else if (text) {
			manual.push(`Paste this into where your proxy reads dynamic files, with upstream ${proposedListen}:\n${text.trimEnd()}`);
		}
		if (coolify) manual.push("Coolify: Servers → Proxy → Dynamic Configurations → add yard.yaml with the file above; Traefik reloads it by itself.");
		else if (flavor === "nginx") manual.push("Reload nginx after the file is in place (nginx -s reload).");
		if (h.listenFrom === "env") manual.unshift(`RUNNER_HOSTING_LISTEN sets the listen address: change it to ${proposedListen} and restart the runner.`);
		plan.listen = h.listenFrom === "env" ? null : proposedListen;
		const diff = changes.map((c) => unifiedDiff(c.target, c.before, c.after)).join("\n");
		proposal = { id: proposalId(changes), summary: `Listen on ${proposedListen} (${preferred()?.network}'s gateway) instead of ${h.listen}, and point the proxy's route at it.`, changes, unifiedDiff: diff, manual, applicable: plan.listen !== null };
	}
	if (reachableFail && !proposal) {
		skipped.push({ check: "proposal", why: `no change can be proposed automatically: ${reachCause}.` });
	}

	return { report: { mode, modeSummary, checks, skipped, proposal, route }, plan };
}
