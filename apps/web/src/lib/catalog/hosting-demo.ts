/**
 * Hosting as the API answers it for a runner's Hosting section (`state/runner-hosting.test.ts` reads it).
 */
import { dnsRecords as records } from "./stories/fixtures.ts";

const T0 = Date.UTC(2026, 9, 9, 9, 0, 0);
const MIN = 60_000;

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
		lastError: "port 443 is taken by coolify-proxy: set another listen address in the computer's Hosting settings in Yard (such as 127.0.0.1:8443, with Free subdomain in tunnel mode), or RUNNER_HOSTING_LISTEN on the machine and restart the runner",
	},
};
