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
import { errorText } from "./nav.ts";

export type RunnerHosting = components["schemas"]["RunnerHosting"];
export type RunnerHostingBody = components["schemas"]["RunnerHostingBody"];
export type HostingTls = RunnerHosting["tls"];

/** Whose runner it is, which decides the routes: an org admin's, its owner's, or an instance admin's. */
export type HostingScope = { kind: "org"; org: string; id: string } | { kind: "me"; id: string } | { kind: "admin"; id: string };

export const TLS_OPTIONS: { value: HostingTls; label: string; hint: string }[] = [
	{ value: "http01", label: "Automatic (HTTP-01)", hint: "Let's Encrypt per name; needs port 80 open" },
	{ value: "dns01", label: "Automatic wildcard (DNS-01)", hint: "One *.domain certificate; needs a Cloudflare token on the machine" },
	{ value: "manual", label: "My certificate", hint: "Files set on the machine: yard runner hosting set --cert --key" },
	{ value: "off", label: "Off", hint: "Plain http here; an https proxy or tunnel in front" },
];

/** `host:port`, as the API checks it (`HostingListen`). */
const LISTEN = /^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-fA-F:.]+\]|[A-Za-z0-9.-]+):(\d{1,5})$/;
/** A free address behind another proxy that holds 80 and 443 (Coolify's, Caddy, nginx): the tunnel reaches it from the machine itself. */
export const BEHIND_PROXY_LISTEN = "127.0.0.1:8443";

const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/** The Hosting form: what is typed, whether it differs from what is saved, and the body it sends. */
export class HostingForm {
	enabled = $state(false);
	domain = $state("");
	tls = $state<HostingTls>("http01");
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
		this.tls = hosting.tls === "off" && !hosting.enabled ? "http01" : hosting.tls;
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
		if (this.listen.trim() && (!l || Number(l[3]) < 1 || Number(l[3]) > 65535)) out.listen = `host:port, such as ${BEHIND_PROXY_LISTEN}`;
		if (this.publicSubdomains && this.publicMode === "proxy" && !this.publicOrigin.trim()) out.publicOrigin = "Where the edge reaches this runner, e.g. 203.0.113.7:443";
		return out;
	}

	get dirty(): boolean {
		const s = this.#saved;
		if (!s) return true;
		return (
			this.enabled !== s.enabled ||
			this.domain.trim().toLowerCase() !== (s.domain?.domain ?? "") ||
			this.tls !== s.tls ||
			this.maxApps.trim() !== (s.maxApps === null ? "" : String(s.maxApps)) ||
			this.listen.trim() !== (s.listen ?? "") ||
			this.publicSubdomains !== s.publicSubdomains ||
			this.publicMode !== s.publicMode ||
			this.publicOrigin.trim() !== (s.publicOrigin ?? "") ||
			this.acceptsWorkspaces !== s.acceptsWorkspaces
		);
	}

	/** Another proxy holds the port: move the proxy to a free local address and reach it through the edge's tunnel (when there is an edge). */
	moveOffTakenPort(edge: boolean): void {
		this.listen = BEHIND_PROXY_LISTEN;
		if (edge && !this.domain.trim()) {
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
			tls: this.tls,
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
	return `Empty: 0.0.0.0:443. Behind another proxy on the machine (Coolify, Caddy, nginx), use a free one such as ${BEHIND_PROXY_LISTEN}.`;
}

export class RunnerHostingState {
	hosting = $state.raw<RunnerHosting | null>(null);
	form = $state<HostingForm | null>(null);
	error = $state<string | null>(null);
	/** What is in flight. */
	busy = $state<"save" | "verify" | "edge" | "vouch" | "domain" | null>(null);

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
			this.#take(await this.#get(s), false);
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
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
