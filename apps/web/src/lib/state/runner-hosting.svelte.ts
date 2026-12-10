/**
 * A runner's Hosting settings (docs/hosting.md): what the API says about them
 * (`…/runners/{id}/hosting`: the settings, the domain's status and DNS
 * records, the runner's live state), the form being edited, Verify, and for
 * an official runner the public edge and an admin's vouching for its domain.
 * The same for an organization's runner, a personal one and an official one;
 * only the routes differ.
 */
import type { components } from "@yard/shared/client";
import { channels } from "@yard/shared/protocol";
import { api, unwrap } from "#lib/api.ts";
import { live } from "#lib/realtime/live.ts";
import { errorText } from "#lib/format/nav.ts";
import { LISTEN_EXAMPLE, type TlsChoice } from "#lib/format/runner-hosting.ts";

export { BEHIND_DOCS, behindDocs, hostingStateLines, LISTEN_EXAMPLE, listenHint, listenSuggestion, portTaken, proxyConfigStale, rememberCopiedUpstream, TLS_OPTIONS, type TlsChoice } from "#lib/format/runner-hosting.ts";

export type RunnerHosting = components["schemas"]["RunnerHosting"];
export type RunnerHostingBody = components["schemas"]["RunnerHostingBody"];
export type RunnerProxyConfig = components["schemas"]["RunnerProxyConfig"];
export type RunnerRouteCheck = components["schemas"]["RunnerRouteCheck"];
export type HostingDoctorReport = components["schemas"]["HostingDoctorReport"];
export type HostingDoctorApplyResult = components["schemas"]["HostingDoctorApplyResult"];
export type HostingTls = RunnerHosting["tls"];
export type ProxyFlavor = RunnerProxyConfig["flavor"];
export type HostingBusy = "save" | "verify" | "edge" | "vouch" | "domain" | "route" | "doctor" | "apply" | null;

/** Whose runner it is, which decides the routes: an org admin's, its owner's, or an instance admin's. */
export type HostingScope = { kind: "org"; org: string; id: string } | { kind: "me"; id: string } | { kind: "admin"; id: string };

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
const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/** The Hosting form: what is typed, whether it differs from what is saved, and the body it sends. */
export class HostingForm {
	enabled = $state(false);
	domain = $state("");
	tls = $state<TlsChoice>("http01");
	maxApps = $state("");
	/** Official hosting: apps one organization may run here; empty: no cap. */
	maxAppsPerOrg = $state("");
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
		this.maxAppsPerOrg = hosting.maxAppsPerOrg == null ? "" : String(hosting.maxAppsPerOrg);
		this.listen = hosting.listen ?? "";
		this.publicSubdomains = hosting.publicSubdomains;
		this.publicMode = hosting.publicMode;
		this.publicOrigin = hosting.publicOrigin ?? "";
		this.acceptsWorkspaces = hosting.acceptsWorkspaces;
	}

	get errors(): { domain?: string; maxApps?: string; maxAppsPerOrg?: string; listen?: string; publicOrigin?: string } {
		const out: { domain?: string; maxApps?: string; maxAppsPerOrg?: string; listen?: string; publicOrigin?: string } = {};
		const d = this.domain.trim().toLowerCase();
		if (d && !DOMAIN.test(d) && !d.endsWith("localhost")) out.domain = "A domain such as apps.example.com";
		const n = this.maxApps.trim();
		if (n && (!/^\d+$/.test(n) || Number(n) < 1 || Number(n) > 1000)) out.maxApps = "A number from 1 to 1000";
		const per = this.maxAppsPerOrg.trim();
		if (per && (!/^\d+$/.test(per) || Number(per) < 1 || Number(per) > 1000)) out.maxAppsPerOrg = "A number from 1 to 1000";
		const l = this.listen.trim().match(LISTEN);
		if (this.listen.trim() && (!l || Number(l[3]) < 1 || Number(l[3]) > 65535)) out.listen = `host:port, such as ${LISTEN_EXAMPLE}`;
		if (this.publicSubdomains && this.publicMode === "proxy" && !this.publicOrigin.trim()) out.publicOrigin = "Where the edge reaches this computer, e.g. 203.0.113.7:443";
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
			this.maxAppsPerOrg.trim() !== (s.maxAppsPerOrg == null ? "" : String(s.maxAppsPerOrg)) ||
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
			maxAppsPerOrg: this.maxAppsPerOrg.trim() ? Number(this.maxAppsPerOrg.trim()) : null,
			listen: this.listen.trim() || null,
			publicSubdomains: this.publicSubdomains,
			publicMode: this.publicMode,
			publicOrigin: this.publicOrigin.trim() || null,
			acceptsWorkspaces: this.acceptsWorkspaces,
		};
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

	/** Loads now and again whenever the API says the runner's hosting changed (`runner.hosting`), while the settings are open. */
	watch(): () => void {
		const s = this.scope();
		if (!s) return () => {};
		return live({ channels: [channels.runner(s.id)], matches: (e) => e.name === "runner.hosting", load: () => void this.load() });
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
