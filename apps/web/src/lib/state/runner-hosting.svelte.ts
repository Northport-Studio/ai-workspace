/**
 * A runner's Hosting settings (docs/hosting.md): what the API says about them
 * (`…/runners/{id}/hosting`: the settings, the domain's status and DNS
 * records, the runner's live state), the form being edited, Verify, and for
 * an official runner the public edge and an admin's vouching for its domain.
 * The same for an organization's runner, a personal one and an official one;
 * only the routes differ.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export type RunnerHosting = components["schemas"]["RunnerHosting"];
export type RunnerHostingBody = components["schemas"]["RunnerHostingBody"];
export type RunnerProxyConfig = components["schemas"]["RunnerProxyConfig"];
export type RunnerRouteCheck = components["schemas"]["RunnerRouteCheck"];
export type HostingDoctorReport = components["schemas"]["HostingDoctorReport"];
export type HostingDoctorApplyResult = components["schemas"]["HostingDoctorApplyResult"];
export type HostingTls = RunnerHosting["tls"];
/** What the TLS select offers: "behind" is a view of `off` (the API still gets `off`), shown when another proxy does TLS. */
export type TlsChoice = HostingTls | "behind";
export type ProxyFlavor = RunnerProxyConfig["flavor"];
export type HostingBusy = "save" | "verify" | "edge" | "vouch" | "domain" | "route" | "doctor" | "apply" | null;

/** The page of the docs that explains running behind another proxy; sections are its anchors. */
export const BEHIND_DOCS = "/docs/install/behind-proxy";
export const behindDocs = (section: "detect" | "snippet" | "wildcard" | "doctor" | "names" | "security" | "several" = "detect") => `${BEHIND_DOCS}#${section}`;

/** Whose runner it is, which decides the routes: an org admin's, its owner's, or an instance admin's. */
export type HostingScope = { kind: "org"; org: string; id: string } | { kind: "me"; id: string } | { kind: "admin"; id: string };

export const TLS_OPTIONS: { value: TlsChoice; label: string; hint: string }[] = [
	{ value: "http01", label: "Automatic (HTTP-01)", hint: "Let's Encrypt per name; needs port 80 open" },
	{ value: "dns01", label: "Automatic wildcard (DNS-01)", hint: "One *.domain certificate; needs a Cloudflare token on the machine" },
	{ value: "manual", label: "My certificate", hint: "Files set on the machine: yard runner hosting set --cert --key" },
	{ value: "behind", label: "Behind another proxy", hint: "Coolify, Traefik, nginx or Caddy already holds 80/443: it does TLS and passes your domain on to this runner" },
	{ value: "off", label: "Off (plain http)", hint: "Plain http here; an https proxy or tunnel in front" },
];

/** Whether the runner is, or is set up to be, behind another proxy: detected, or TLS off on a private address. */
export function isBehindProxy(hosting: RunnerHosting): boolean {
	if (hosting.state?.behindProxy) return true;
	const l = (hosting.listen ?? "").split(":")[0] ?? "";
	return hosting.tls === "off" && hosting.enabled && (l === "127.0.0.1" || l === "localhost" || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(l));
}

/** What the TLS select shows for saved settings. */
export const tlsChoice = (hosting: RunnerHosting): TlsChoice => (isBehindProxy(hosting) ? "behind" : hosting.tls === "off" && !hosting.enabled ? "http01" : hosting.tls);

/** `host:port`, as the API checks it (`HostingListen`). */
const LISTEN = /^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-fA-F:.]+\]|[A-Za-z0-9.-]+):(\d{1,5})$/;
/**
 * What an address looks like, for placeholders and messages only: it is never filled in. Each runner on a server
 * needs its own port, so the runner picks the first free one from 8443 and keeps it; the form shows that one.
 */
export const LISTEN_EXAMPLE = "127.0.0.1:8443";

const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/** The Hosting form: what is typed, whether it differs from what is saved, and the body it sends. */
export class HostingForm {
	enabled = $state(false);
	domain = $state("");
	tls = $state<TlsChoice>("http01");
	maxApps = $state("");
	listen = $state("");
	publicSubdomains = $state(false);
	publicMode = $state<"proxy" | "tunnel">("tunnel");
	publicOrigin = $state("");
	acceptsWorkspaces = $state(true);
	#saved = $state<RunnerHosting | null>(null);

	constructor(hosting: RunnerHosting) {
		this.reset(hosting);
	}

	reset(hosting: RunnerHosting): void {
		this.#saved = hosting;
		this.enabled = hosting.enabled;
		this.domain = hosting.domain?.domain ?? "";
		this.tls = tlsChoice(hosting);
		this.maxApps = hosting.maxApps === null ? "" : String(hosting.maxApps);
		this.listen = hosting.listen ?? "";
		this.publicSubdomains = hosting.publicSubdomains;
		this.publicMode = hosting.publicMode;
		this.publicOrigin = hosting.publicOrigin ?? "";
		this.acceptsWorkspaces = hosting.acceptsWorkspaces;
	}

	get errors(): { domain?: string; maxApps?: string; listen?: string; publicOrigin?: string } {
		const out: { domain?: string; maxApps?: string; listen?: string; publicOrigin?: string } = {};
		const d = this.domain.trim().toLowerCase();
		if (d && !DOMAIN.test(d) && !d.endsWith("localhost")) out.domain = "A domain such as apps.example.com";
		const n = this.maxApps.trim();
		if (n && (!/^\d+$/.test(n) || Number(n) < 1 || Number(n) > 1000)) out.maxApps = "A number from 1 to 1000";
		const l = this.listen.trim().match(LISTEN);
		if (this.listen.trim() && (!l || Number(l[3]) < 1 || Number(l[3]) > 65535)) out.listen = `host:port, such as ${LISTEN_EXAMPLE}`;
		if (this.publicSubdomains && this.publicMode === "proxy" && !this.publicOrigin.trim()) out.publicOrigin = "Where the edge reaches this runner, e.g. 203.0.113.7:443";
		return out;
	}

	get dirty(): boolean {
		const s = this.#saved;
		if (!s) return true;
		return (
			this.enabled !== s.enabled ||
			this.domain.trim().toLowerCase() !== (s.domain?.domain ?? "") ||
			this.tls !== tlsChoice(s) ||
			this.maxApps.trim() !== (s.maxApps === null ? "" : String(s.maxApps)) ||
			this.listen.trim() !== (s.listen ?? "") ||
			this.publicSubdomains !== s.publicSubdomains ||
			this.publicMode !== s.publicMode ||
			this.publicOrigin.trim() !== (s.publicOrigin ?? "") ||
			this.acceptsWorkspaces !== s.acceptsWorkspaces
		);
	}

	/** Another proxy holds the port: move the proxy to a free local address and reach it through the edge's tunnel (when there is an edge). */
	moveOffTakenPort(edge: boolean, address: string | null = null): void {
		// No address given: the field stays empty and the runner picks (and keeps) the first free port itself.
		this.listen = address ?? "";
		this.tls = "behind";
		// A domain of its own, typed or saved, keeps its route: the other proxy passes it on. The free subdomain is for runners without one.
		if (edge && !this.domain.trim() && !this.#saved?.domain) {
			this.publicSubdomains = true;
			this.publicMode = "tunnel";
		}
	}

	/** What `PUT …/hosting` gets, or null while a field is wrong. */
	get body(): RunnerHostingBody | null {
		if (Object.keys(this.errors).length) return null;
		const max = this.maxApps.trim();
		return {
			enabled: this.enabled,
			domain: this.domain.trim().toLowerCase() || null,
			tls: this.tls === "behind" ? "off" : this.tls,
			maxApps: max ? Number(max) : null,
			listen: this.listen.trim() || null,
			publicSubdomains: this.publicSubdomains,
			publicMode: this.publicMode,
			publicOrigin: this.publicOrigin.trim() || null,
			acceptsWorkspaces: this.acceptsWorkspaces,
		};
	}
}

/** One line per part of what the runner reported: the proxy, its ports, the certificate, Docker, the tunnel. */
export function hostingStateLines(hosting: RunnerHosting): { label: string; value: string; tone: "ok" | "warn" | "danger" | "neutral" }[] {
	const s = hosting.state;
	if (!hosting.enabled) return [];
	if (!s) return [{ label: "Runner", value: hosting.supported === false ? "Too old to host apps: update it (yard update)" : "Has not reported yet (offline, or connecting)", tone: hosting.supported === false ? "danger" : "neutral" }];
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
	if (s?.listenFrom === "machine") return `The machine sets ${s.listen} (yard runner hosting set --listen), which wins over this field; --listen yard drops it.`;
	if (s && !s.listenFrom && hosting.listen) return "This runner is too old to take it from here: update it (yard update), or set RUNNER_HOSTING_LISTEN on the machine.";
	if (s?.behindProxy) return `Found ${s.behindProxy.owner} on the port, so this runner listens on ${s.listen} for it. Empty here keeps that.`;
	if (s?.listen && hosting.tls === "off") return `This runner listens on ${s.listen}. Each runner on one server needs its own port, so it picked the first free one and keeps it.`;
	return "Empty: 0.0.0.0:443, or a free local port (from 8443) on its own when another proxy holds the port. Each runner on one server needs its own port.";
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

export class RunnerHostingState {
	/** The config to paste into the other proxy, and what "Test route" last found. */
	proxyConfig = $state.raw<RunnerProxyConfig | null>(null);
	route = $state.raw<RunnerRouteCheck | null>(null);
	flavor = $state<ProxyFlavor>("traefik");
	upstream = $state<"loopback" | "bridge">("loopback");
	/** The last hosting-doctor report (read only), and what Apply wrote the last time. */
	doctor = $state.raw<HostingDoctorReport | null>(null);
	applied = $state.raw<string[]>([]);
	hosting = $state.raw<RunnerHosting | null>(null);
	form = $state<HostingForm | null>(null);
	error = $state<string | null>(null);
	/** What is in flight. */
	busy = $state<HostingBusy>(null);

	constructor(private readonly scope: () => HostingScope | null) {}

	#get(s: HostingScope) {
		if (s.kind === "org") return unwrap(api.GET("/v1/orgs/{org}/runners/{id}/hosting", { params: { path: { org: s.org, id: s.id } } }));
		if (s.kind === "me") return unwrap(api.GET("/v1/me/runners/{id}/hosting", { params: { path: { id: s.id } } }));
		return unwrap(api.GET("/v1/admin/runners/{id}/hosting", { params: { path: { id: s.id } } }));
	}

	#put(s: HostingScope, body: RunnerHostingBody) {
		if (s.kind === "org") return unwrap(api.PUT("/v1/orgs/{org}/runners/{id}/hosting", { params: { path: { org: s.org, id: s.id } }, body }));
		if (s.kind === "me") return unwrap(api.PUT("/v1/me/runners/{id}/hosting", { params: { path: { id: s.id } }, body }));
		return unwrap(api.PUT("/v1/admin/runners/{id}/hosting", { params: { path: { id: s.id } }, body }));
	}

	#verify(s: HostingScope) {
		if (s.kind === "org") return unwrap(api.POST("/v1/orgs/{org}/runners/{id}/hosting/verify", { params: { path: { org: s.org, id: s.id } } }));
		if (s.kind === "me") return unwrap(api.POST("/v1/me/runners/{id}/hosting/verify", { params: { path: { id: s.id } } }));
		return unwrap(api.POST("/v1/admin/runners/{id}/hosting/verify", { params: { path: { id: s.id } } }));
	}

	/** Takes what the API answered; the form follows unless someone is typing in it. */
	#take(next: RunnerHosting, resetForm: boolean): void {
		this.hosting = next;
		if (!this.form) this.form = new HostingForm(next);
		else if (resetForm || !this.form.dirty) this.form.reset(next);
	}

	async load(): Promise<void> {
		const s = this.scope();
		if (!s) return;
		try {
			const next = await this.#get(s);
			this.#take(next, false);
			this.error = null;
			if (isBehindProxy(next)) await this.loadProxyConfig();
		} catch (err) {
			this.error = errorText(err);
		}
	}

	/** The config for the other proxy, from the saved settings and the runner's state (no round trip to the runner). */
	async loadProxyConfig(): Promise<void> {
		const s = this.scope();
		if (!s) return;
		const query = { flavor: this.flavor, upstream: this.upstream };
		try {
			if (s.kind === "org") this.proxyConfig = await unwrap(api.GET("/v1/orgs/{org}/runners/{id}/hosting/proxy-config", { params: { path: { org: s.org, id: s.id }, query } }));
			else if (s.kind === "me") this.proxyConfig = await unwrap(api.GET("/v1/me/runners/{id}/hosting/proxy-config", { params: { path: { id: s.id }, query } }));
			else this.proxyConfig = await unwrap(api.GET("/v1/admin/runners/{id}/hosting/proxy-config", { params: { path: { id: s.id }, query } }));
		} catch (err) {
			this.error = errorText(err);
		}
	}

	pickFlavor(flavor: ProxyFlavor): void {
		this.flavor = flavor;
		void this.loadProxyConfig();
	}

	pickUpstream(upstream: "loopback" | "bridge"): void {
		this.upstream = upstream;
		void this.loadProxyConfig();
	}

	/** "Test route": a sample host under the verified domain, through the other proxy; says what is missing. */
	async testRoute(): Promise<void> {
		const s = this.scope();
		if (!s || this.busy) return;
		this.busy = "route";
		this.error = null;
		try {
			if (s.kind === "org") this.route = await unwrap(api.POST("/v1/orgs/{org}/runners/{id}/hosting/test-route", { params: { path: { org: s.org, id: s.id } } }));
			else if (s.kind === "me") this.route = await unwrap(api.POST("/v1/me/runners/{id}/hosting/test-route", { params: { path: { id: s.id } } }));
			else this.route = await unwrap(api.POST("/v1/admin/runners/{id}/hosting/test-route", { params: { path: { id: s.id } } }));
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busy = null;
		}
	}

	/** "Hosting doctor": the mode found, a checklist and a proposed fix; changes nothing. */
	async runDoctor(): Promise<void> {
		const s = this.scope();
		if (!s || this.busy) return;
		this.busy = "doctor";
		this.error = null;
		try {
			if (s.kind === "org") this.doctor = await unwrap(api.POST("/v1/orgs/{org}/runners/{id}/hosting/doctor", { params: { path: { org: s.org, id: s.id } } }));
			else if (s.kind === "me") this.doctor = await unwrap(api.POST("/v1/me/runners/{id}/hosting/doctor", { params: { path: { id: s.id } } }));
			else this.doctor = await unwrap(api.POST("/v1/admin/runners/{id}/hosting/doctor", { params: { path: { id: s.id } } }));
			this.applied = [];
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busy = null;
		}
	}

	/** Apply: only what the shown proposal listed; the report then refreshes with the new route test. */
	async applyDoctor(): Promise<void> {
		const s = this.scope();
		const proposal = this.doctor?.proposal;
		if (!s || !proposal?.applicable || this.busy) return;
		this.busy = "apply";
		this.error = null;
		const body = { proposalId: proposal.id };
		try {
			let r: HostingDoctorApplyResult;
			if (s.kind === "org") r = await unwrap(api.POST("/v1/orgs/{org}/runners/{id}/hosting/doctor/apply", { params: { path: { org: s.org, id: s.id } }, body }));
			else if (s.kind === "me") r = await unwrap(api.POST("/v1/me/runners/{id}/hosting/doctor/apply", { params: { path: { id: s.id } }, body }));
			else r = await unwrap(api.POST("/v1/admin/runners/{id}/hosting/doctor/apply", { params: { path: { id: s.id } }, body }));
			this.doctor = r.report;
			this.applied = r.applied;
			if (r.report.route) this.route = r.report.route;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busy = null;
		}
	}

	/** Loads now and every few seconds while the settings are open, so the live state follows. */
	watch(): () => void {
		void this.load();
		const timer = setInterval(() => void this.load(), 5_000);
		return () => clearInterval(timer);
	}

	async #run(what: NonNullable<RunnerHostingState["busy"]>, work: () => Promise<RunnerHosting>): Promise<boolean> {
		if (this.busy) return false;
		this.busy = what;
		this.error = null;
		try {
			this.#take(await work(), true);
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}

	save(): Promise<boolean> {
		const s = this.scope();
		const body = this.form?.body;
		if (!s || !body) return Promise.resolve(false);
		return this.#run("save", () => this.#put(s, body));
	}

	verify(): Promise<boolean> {
		const s = this.scope();
		if (!s) return Promise.resolve(false);
		return this.#run("verify", () => this.#verify(s));
	}

	/** Instance admins: make this official runner the public edge, or stop. */
	setEdge(edge: boolean): Promise<boolean> {
		const s = this.scope();
		if (s?.kind !== "admin") return Promise.resolve(false);
		return this.#run("edge", () => unwrap(api.PUT("/v1/admin/runners/{id}/hosting/edge", { params: { path: { id: s.id } }, body: { edge } })));
	}

	/** Another domain for this runner's hosting: pending until its TXT record is seen. */
	addDomain(domain: string): Promise<boolean> {
		const s = this.scope();
		if (!s) return Promise.resolve(false);
		const body = { domain: domain.trim().toLowerCase() };
		return this.#run("domain", () => {
			if (s.kind === "org") return unwrap(api.POST("/v1/orgs/{org}/runners/{id}/hosting/domains", { params: { path: { org: s.org, id: s.id } }, body }));
			if (s.kind === "me") return unwrap(api.POST("/v1/me/runners/{id}/hosting/domains", { params: { path: { id: s.id } }, body }));
			return unwrap(api.POST("/v1/admin/runners/{id}/hosting/domains", { params: { path: { id: s.id } }, body }));
		});
	}

	/** Gives one of the runner's domains up. */
	removeDomain(domain: string): Promise<boolean> {
		const s = this.scope();
		if (!s) return Promise.resolve(false);
		return this.#run("domain", () => {
			if (s.kind === "org") return unwrap(api.DELETE("/v1/orgs/{org}/runners/{id}/hosting/domains/{domain}", { params: { path: { org: s.org, id: s.id, domain } } }));
			if (s.kind === "me") return unwrap(api.DELETE("/v1/me/runners/{id}/hosting/domains/{domain}", { params: { path: { id: s.id, domain } } }));
			return unwrap(api.DELETE("/v1/admin/runners/{id}/hosting/domains/{domain}", { params: { path: { id: s.id, domain } } }));
		});
	}

	/** Instance admins: an official runner's domain verified without DNS (audited). */
	vouch(): Promise<boolean> {
		const s = this.scope();
		if (s?.kind !== "admin") return Promise.resolve(false);
		return this.#run("vouch", () => unwrap(api.POST("/v1/admin/runners/{id}/hosting/domain/vouch", { params: { path: { id: s.id } } })));
	}
}
