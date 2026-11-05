/**
 * Hosting as the API answers it, for the screenshots of a runner's Hosting
 * section and Admin → Public hosting: the capture stack has no Docker and no
 * edge, so these routes are answered with this data (see targets.ts).
 */
const T0 = Date.UTC(2026, 9, 9, 9, 0, 0);
const MIN = 60_000;
const DAY = 24 * 3600_000;

const records = (domain: string, token: string) => [
	{ type: "TXT" as const, name: `_yard-verify.${domain}`, value: `yard-verify=${token}`, purpose: "Proves this runner may serve the domain." },
	{ type: "A" as const, name: domain, value: null, purpose: "The domain itself → the runner's machine (A/AAAA, or a CNAME to it)." },
	{ type: "A" as const, name: `*.${domain}`, value: null, purpose: "Every app under it → the same machine." },
];

const state = {
	enabled: true,
	docker: true,
	proxy: "up" as const,
	ports: ["0.0.0.0:443", "0.0.0.0:80", "127.0.0.1:7481"],
	certificate: "acme" as const,
	originCertificate: null,
	fingerprint: null,
	tunnel: "connected" as const,
	tunnels: null,
	maxApps: 20,
	lastError: null,
	listen: "0.0.0.0:443",
	listenFrom: "default" as const,
};

const PENDING = { domain: "apps.northport.dev", status: "pending" as const, method: null, verifiedAt: null, lastCheckedAt: new Date(T0 - 2 * MIN).toISOString(), lastError: "_yard-verify.apps.northport.dev has no TXT record.", graceUntil: null, records: records("apps.northport.dev", "9f2c41b07a3e4d58b1c6e0f2a7d3b915") };

/** `GET …/runners/{id}/hosting`: on, its domain waiting for the TXT record, a free subdomain through the tunnel. */
export const DEMO_RUNNER_HOSTING = {
	enabled: true,
	supported: true,
	domain: PENDING,
	domains: [PENDING],
	tls: "http01" as const,
	maxApps: null,
	listen: null,
	publicSubdomains: true,
	publicMode: "tunnel" as const,
	publicOrigin: null,
	publicOriginStatus: null,
	publicOriginError: null,
	acceptsWorkspaces: true,
	edge: false,
	edgeDomain: "yrd.sh",
	state,
};

/** A runner on a Coolify server: `coolify-proxy` holds 443, so the proxy is down and the section offers a free address. */
export const DEMO_COOLIFY_HOSTING = {
	...DEMO_RUNNER_HOSTING,
	domain: null,
	domains: [],
	tls: "off" as const,
	publicSubdomains: false,
	state: {
		...state,
		proxy: "down" as const,
		ports: [],
		certificate: "none" as const,
		tunnel: "off" as const,
		lastError: "port 443 is taken by coolify-proxy: set another listen address in the runner's Hosting settings in Yard (such as 127.0.0.1:8443, with Free subdomain in tunnel mode), or RUNNER_HOSTING_LISTEN on the machine and restart the runner",
	},
};

const VERIFIED = { domain: "apps.northport.dev", status: "verified" as const, method: "txt" as const, verifiedAt: new Date(T0 - DAY).toISOString(), lastCheckedAt: new Date(T0 - 5 * MIN).toISOString(), lastError: null, graceUntil: null, records: records("apps.northport.dev", "9f2c41b07a3e4d58b1c6e0f2a7d3b915") };

/** A runner that found `coolify-proxy` on 443 by itself and went behind it: loopback, TLS off, a verified domain. */
export const DEMO_BEHIND_HOSTING = {
	...DEMO_RUNNER_HOSTING,
	domain: VERIFIED,
	domains: [VERIFIED],
	tls: "http01" as const,
	publicSubdomains: false,
	state: {
		...state,
		ports: ["127.0.0.1:8443"],
		certificate: "none" as const,
		tunnel: "off" as const,
		listen: "127.0.0.1:8443",
		listenFrom: "default" as const,
		behindProxy: { owner: "coolify-proxy", ownerKind: "container" as const, upstream: "127.0.0.1:8443", bridgeUpstream: "172.17.0.1:8443", reason: "Port 443 is held by coolify-proxy, so this runner listens on 127.0.0.1:8443 and your proxy forwards to it." },
	},
};

/** `GET …/hosting/proxy-config?flavor=traefik`: what the Behind another proxy block shows. */
export const DEMO_PROXY_CONFIG = {
	flavor: "traefik" as const,
	path: "/data/coolify/proxy/dynamic/yard.yaml",
	upstream: "127.0.0.1:8443",
	domains: ["apps.northport.dev"],
	bridgeUpstream: "172.17.0.1:8443",
	needsDns01: true,
	error: null,
	text: `# Yard hosting behind this proxy. Save as /data/coolify/proxy/dynamic/yard.yaml (Traefik's file provider reloads it).
http:
  routers:
    yard-apps-northport-dev:
      rule: 'HostRegexp(\`^.+\\.apps\\.northport\\.dev$\`) || Host(\`apps.northport.dev\`)'
      priority: 1
      entryPoints:
        - https
      service: yard-apps-northport-dev
      tls:
        domains:
          - main: apps.northport.dev
            sans:
              - "*.apps.northport.dev"
  services:
    yard-apps-northport-dev:
      loadBalancer:
        passHostHeader: true
        servers:
          - url: "http://127.0.0.1:8443"
`,
};

const EDGE_DOMAIN = { domain: "yrd.sh", status: "verified" as const, method: "admin" as const, verifiedAt: new Date(T0 - 30 * DAY).toISOString(), lastCheckedAt: new Date(T0 - 3 * 3600_000).toISOString(), lastError: null, graceUntil: null, records: records("yrd.sh", "c0ffee1234567890c0ffee1234567890") };

/** The same for the public edge, an official runner. */
export const DEMO_EDGE_HOSTING = {
	...DEMO_RUNNER_HOSTING,
	domain: EDGE_DOMAIN,
	domains: [EDGE_DOMAIN],
	tls: "dns01" as const,
	publicSubdomains: false,
	acceptsWorkspaces: false,
	edge: true,
	state: { ...state, ports: ["0.0.0.0:443"], tunnel: "off" as const, tunnels: 14, maxApps: 0 },
};

const runner = (over: Record<string, unknown>) => ({
	id: "rnr_edge01",
	name: "yard-edge-01",
	kind: "official",
	online: true,
	capabilities: { os: "linux", arch: "x64", hostname: "edge-01", cpus: 4, memBytes: 8 * 2 ** 30, docker: "27.3", gpu: [], display: false, driver: "docker", posixMode: "host", hosting: { docker: true, maxApps: 0 } },
	version: "0.20.0",
	lastSeenAt: new Date(T0 - MIN).toISOString(),
	workspaceCount: 0,
	setupPending: false,
	createdAt: new Date(T0 - 60 * DAY).toISOString(),
	device: { state: "pinned", hostname: "edge-01", os: "linux", pinnedAt: new Date(T0 - 60 * DAY).toISOString(), change: null },
	direct: null,
	owner: null,
	mine: false,
	othersCanEdit: false,
	agentConcurrency: null,
	load: { cpuThreshold: 90, memoryThreshold: 90, hysteresis: 10, maxQueueWaitMinutes: null, autoPauseIdleBoxes: true, busyIdleMinutes: 5 },
	hosting: { enabled: true, domain: "yrd.sh", domainStatus: "verified", publicSubdomains: false, edge: true, acceptsWorkspaces: false },
	org: null,
	...over,
});

/** `GET /v1/admin/runners` with the edge, an official runner for workspaces, and an org's runner that hosts. */
export const DEMO_ADMIN_RUNNERS = {
	runners: [
		runner({}),
		runner({ id: "rnr_std01", name: "yard-standard-01", workspaceCount: 12, hosting: { enabled: false, domain: null, domainStatus: null, publicSubdomains: false, edge: false, acceptsWorkspaces: true } }),
		runner({ id: "rnr_np01", name: "preview-01", kind: "org", org: { id: "org_northport", name: "Northport" }, hosting: { enabled: true, domain: "apps.northport.dev", domainStatus: "verified", publicSubdomains: true, edge: false, acceptsWorkspaces: false } }),
	],
};

const label = (name: string, org: { id: string; name: string; slug: string }, app: string, over: Record<string, unknown> = {}) => ({
	label: name,
	url: `https://${name}.yrd.sh`,
	org,
	project: { id: `ctr_${name}`, slug: "bulk-select", title: "Bulk select" },
	repo: "atlas",
	app,
	port: "web",
	state: "running",
	visibility: "team",
	runner: { id: "rnr_np01", name: "alex-laptop", mode: "tunnel" },
	suspendedAt: null,
	suspendedReason: null,
	createdAt: new Date(T0 - 3 * DAY).toISOString(),
	...over,
});
const NORTHPORT = { id: "org_northport", name: "Northport", slug: "northport" };
const HARBOR = { id: "org_harbor", name: "Harbor Labs", slug: "harbor" };

/** `GET /v1/admin/public-hosting`. */
export const DEMO_PUBLIC_HOSTING = {
	edge: { id: "rnr_edge01", name: "yard-edge-01", online: true, domain: "yrd.sh", tunnels: 14 },
	limits: { ipPerMinute: 300, labelPerMinute: 1200, streamsPerTunnel: 256, tunnelsPerMinute: 10, orgMonthlyBytes: 10 * 1024 ** 3, orgLabels: 10, maxBodyBytes: 50 * 1024 ** 2 },
	labels: [
		label("web-k3j2m1x9", NORTHPORT, "web"),
		label("api-p7q2w9rt", NORTHPORT, "api", { visibility: "public", runner: { id: "rnr_np01", name: "preview-01", mode: "proxy" } }),
		label("web-atlas-harbor", HARBOR, "web", { state: "stopped" }),
		label("login-m4x8s2va", HARBOR, "login", { suspendedAt: new Date(T0 - DAY).toISOString(), suspendedReason: "phishing page" }),
	],
	orgs: [
		{ ...NORTHPORT, suspendedAt: null, suspendedReason: null, usage: { month: "2026-10", bytes: 3.4 * 1024 ** 3, requests: 182_340, limitBytes: 10 * 1024 ** 3, labels: 2, labelLimit: 10 } },
		{ ...HARBOR, suspendedAt: null, suspendedReason: null, usage: { month: "2026-10", bytes: 220 * 1024 ** 2, requests: 9_120, limitBytes: 10 * 1024 ** 3, labels: 2, labelLimit: 10 } },
	],
};

/** `GET /v1/admin/runner-promotions`: Northport's hosting runner submitted to become official, with what confirming changes. */
export const DEMO_PROMOTIONS = {
	promotions: [
		{
			id: "rpr_demo01",
			runner: { id: "rnr_np01", name: "preview-01", online: true, hostingEnabled: true },
			from: { scope: "org", org: { id: "org_northport", name: "Northport" }, owner: null },
			requestedBy: { id: "usr_alex", name: "Alex Kim" },
			tier: "pro",
			hosting: "keep",
			releaseDomains: ["staging.northport.dev"],
			note: "Our preview box has spare room: let other teams host on it.",
			createdAt: new Date(T0 - 40 * MIN).toISOString(),
			preview: {
				orgs: [{ id: "org_northport", name: "Northport", workspaces: 3 }],
				workspaces: 3,
				runningApps: 5,
				domains: [
					{ domain: "apps.northport.dev", status: "verified" },
					{ domain: "staging.northport.dev", status: "verified" },
				],
				publishedPorts: 2,
				edgeLabels: 4,
				nameTaken: false,
				edgeTaken: true,
			},
		},
	],
};
