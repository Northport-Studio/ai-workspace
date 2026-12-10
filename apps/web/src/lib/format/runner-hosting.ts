import type { components } from "@yard/shared/client";

type RunnerHosting = components["schemas"]["RunnerHosting"];
/** What the TLS select offers: "behind" is a view of `off` (the API still gets `off`), shown when another proxy does TLS. */
export type TlsChoice = components["schemas"]["RunnerHosting"]["tls"] | "behind";

/** The page of the docs that explains running behind another proxy; sections are its anchors. */
export const BEHIND_DOCS = "/docs/install/behind-proxy";
export const behindDocs = (section: "detect" | "snippet" | "wildcard" | "doctor" | "names" | "security" | "several" = "detect") => `${BEHIND_DOCS}#${section}`;

export const TLS_OPTIONS: { value: TlsChoice; label: string; hint: string }[] = [
	{ value: "http01", label: "Automatic (HTTP-01)", hint: "Let's Encrypt per name; needs port 80 open" },
	{ value: "dns01", label: "Automatic wildcard (DNS-01)", hint: "One *.domain certificate; needs a Cloudflare token on the machine" },
	{ value: "manual", label: "My certificate", hint: "Files set on the machine: yard server hosting set --cert --key" },
	{ value: "behind", label: "Behind another proxy", hint: "Coolify, Traefik, nginx or Caddy already holds 80/443: it does TLS and passes your domain on to this computer" },
	{ value: "off", label: "Off (plain http)", hint: "Plain http here; an https proxy or tunnel in front" },
];

/**
 * What an address looks like, for placeholders and messages only: it is never filled in. Each runner on a server
 * needs its own port, so the runner picks the first free one from 8443 and keeps it; the form shows that one.
 */
export const LISTEN_EXAMPLE = "127.0.0.1:8443";

/** One line per part of what the runner reported: the proxy, its ports, the certificate, Docker, the tunnel. */
export function hostingStateLines(hosting: RunnerHosting): { label: string; value: string; tone: "ok" | "warn" | "danger" | "neutral" }[] {
	const s = hosting.state;
	if (!hosting.enabled) return [];
	if (!s) return [{ label: "Computer", value: hosting.supported === false ? "Too old to host apps: update it (yard update)" : "Has not reported yet (offline, or connecting)", tone: hosting.supported === false ? "danger" : "neutral" }];
	const lines: { label: string; value: string; tone: "ok" | "warn" | "danger" | "neutral" }[] = [
		{ label: "Docker", value: s.docker ? "Available" : `Not available${s.dockerReason ? ` (${s.dockerReason})` : ""}: apps cannot run`, tone: s.docker ? "ok" : "danger" },
		{ label: "Proxy", value: { up: "Running", starting: "Starting", down: "Down", off: "Off" }[s.proxy], tone: s.proxy === "up" ? "ok" : s.proxy === "starting" ? "warn" : s.proxy === "down" ? "danger" : "neutral" },
	];
	if (s.ports.length) lines.push({ label: "Ports", value: s.ports.join(", "), tone: "neutral" });
	lines.push({ label: "Certificate", value: { none: "None", manual: "Your certificate", acme: "Automatic", "self-signed": "The proxy's own (pinned by the edge)" }[s.certificate], tone: "neutral" });
	if (hosting.edge) lines.push({ label: "Tunnels", value: `${s.tunnels ?? 0} open`, tone: "neutral" });
	else if (hosting.publicSubdomains && hosting.publicMode === "tunnel") lines.push({ label: "Tunnel", value: { connected: "Connected to the edge", connecting: "Connecting", error: "Cannot reach the edge", off: "Off" }[s.tunnel], tone: s.tunnel === "connected" ? "ok" : s.tunnel === "error" ? "danger" : "warn" });
	if (s.lastError) lines.push({ label: "Last error", value: s.lastError, tone: "danger" });
	return lines;
}

/** The proxy could not start because another container or process holds its port (`portTakenMessage` on the runner). */
export function portTaken(hosting: RunnerHosting): { port: number; holder: string } | null {
	const m = hosting.state?.lastError?.match(/^port (\d+) is taken by ([^:]+):/);
	return m ? { port: Number(m[1]), holder: m[2]! } : null;
}

/** What to say under the listen address: where the one in use comes from, when it is not this field. */
export function listenHint(hosting: RunnerHosting): string {
	const s = hosting.state;
	if (s?.listenFrom === "env") return `The machine sets ${s.listen} (RUNNER_HOSTING_LISTEN), which wins over this field.`;
	if (s?.listenFrom === "machine") return `The machine sets ${s.listen} (yard server hosting set --listen), which wins over this field; --listen yard drops it.`;
	if (s && !s.listenFrom && hosting.listen) return "This computer is too old to take it from here: update it (yard update), or set RUNNER_HOSTING_LISTEN on the machine.";
	if (s?.behindProxy) return `Found ${s.behindProxy.owner} on the port, so this computer listens on ${s.listen} for it. Empty here keeps that.`;
	if (s?.listen && hosting.tls === "off") return `This computer listens on ${s.listen}. Each computer on one server needs its own port, so it picked the first free one and keeps it.`;
	return "Empty: 0.0.0.0:443, or a free local port (from 8443) on its own when another proxy holds the port. Each computer on one server needs its own port.";
}

/** The address to move to when the saved one is taken: the runner's suggestion (loopback or private, never 0.0.0.0). */
export function listenSuggestion(hosting: RunnerHosting): string | null {
	const v = hosting.state?.listenSuggestion ?? null;
	if (!v) return null;
	const host = v.slice(0, v.lastIndexOf(":"));
	return host === "0.0.0.0" || host === "[::]" ? null : v;
}

/** The upstream the pasted proxy file was last copied for, per runner, kept in this browser only. */
const copiedKey = (runner: string) => `yard.hosting.copied-upstream.${runner}`;
export function rememberCopiedUpstream(runner: string, upstream: string): void {
	try {
		localStorage.setItem(copiedKey(runner), upstream);
	} catch {
		// Private window: no stale banner.
	}
}
/** True when the proxy file was copied for another address than the one the runner listens on now. */
export function proxyConfigStale(runner: string, upstream: string | null): boolean {
	if (!upstream) return false;
	try {
		const was = localStorage.getItem(copiedKey(runner));
		return !!was && was !== upstream;
	} catch {
		return false;
	}
}
