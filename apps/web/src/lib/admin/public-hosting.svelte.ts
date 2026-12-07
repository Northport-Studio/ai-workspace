/**
 * Admin → Public hosting (docs/hosting.md, Abuse controls): every free name on
 * the public edge with its org, app and state, each org's traffic this month,
 * suspending a name or a whole org (the edge stops answering within seconds),
 * and the edge's limits.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

type S = components["schemas"];
export type PublicHostingOverview = S["PublicHostingOverview"];
export type PublicLabel = S["PublicLabel"];
export type EdgeLimits = S["EdgeLimits"];

/** The limits form: each field as typed, and what goes to the API. */
export const LIMIT_FIELDS: { key: keyof EdgeLimits; label: string; hint: string; unit?: "GB" | "MB" }[] = [
	{ key: "ipPerMinute", label: "Requests per minute per address", hint: "One visitor's address, across every name" },
	{ key: "labelPerMinute", label: "Requests per minute per name", hint: "All visitors of one app" },
	{ key: "streamsPerTunnel", label: "Open requests per tunnel", hint: "At most 256" },
	{ key: "tunnelsPerMinute", label: "New tunnels per minute per computer", hint: "Reconnects included" },
	{ key: "orgMonthlyBytes", label: "Traffic per organization per month", hint: "In GB; over it the edge answers 429 until next month", unit: "GB" },
	{ key: "orgLabels", label: "Free names per organization", hint: "A start that needs another is refused" },
	{ key: "maxBodyBytes", label: "Largest request body", hint: "In MB", unit: "MB" },
];

const scale = (unit?: "GB" | "MB") => (unit === "GB" ? 1024 ** 3 : unit === "MB" ? 1024 ** 2 : 1);

export class PublicHostingState {
	overview = $state.raw<PublicHostingOverview | null>(null);
	error = $state<string | null>(null);
	busy = $state<string | null>(null);
	/** The limits as typed. */
	limits = $state<Record<string, string>>({});
	filter = $state("");

	get labels(): PublicLabel[] {
		const q = this.filter.trim().toLowerCase();
		const all = this.overview?.labels ?? [];
		return q ? all.filter((l) => [l.label, l.org.name, l.org.slug, l.app, l.repo, l.project.slug].some((x) => x.toLowerCase().includes(q))) : all;
	}

	get limitsDirty(): boolean {
		const current = this.overview?.limits;
		return !!current && LIMIT_FIELDS.some((f) => this.limits[f.key] !== this.#shown(current, f));
	}

	limitError(key: keyof EdgeLimits): string | null {
		const value = this.limits[key]?.trim() ?? "";
		return /^\d+(\.\d+)?$/.test(value) && Number(value) >= 0 ? null : "A number";
	}

	#shown(limits: EdgeLimits, f: (typeof LIMIT_FIELDS)[number]): string {
		const n = limits[f.key] / scale(f.unit);
		return String(Number.isInteger(n) ? n : Number(n.toFixed(2)));
	}

	async load(): Promise<void> {
		try {
			this.overview = await unwrap(api.GET("/v1/admin/public-hosting"));
			const current = this.overview.limits;
			if (!this.limitsDirty || !Object.keys(this.limits).length) this.limits = Object.fromEntries(LIMIT_FIELDS.map((f) => [f.key, this.#shown(current, f)]));
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		}
	}

	async #run(action: string, work: () => Promise<unknown>): Promise<boolean> {
		if (this.busy) return false;
		this.busy = action;
		this.error = null;
		try {
			await work();
			await this.load();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}

	suspendLabel(label: string, reason: string): Promise<boolean> {
		return this.#run(`label:${label}`, () => unwrap(api.POST("/v1/admin/public-hosting/labels/{label}/suspend", { params: { path: { label } }, body: { reason } })));
	}

	unsuspendLabel(label: string): Promise<boolean> {
		return this.#run(`label:${label}`, () => unwrap(api.POST("/v1/admin/public-hosting/labels/{label}/unsuspend", { params: { path: { label } } })));
	}

	suspendOrg(org: string, reason: string): Promise<boolean> {
		return this.#run(`org:${org}`, () => unwrap(api.POST("/v1/admin/public-hosting/orgs/{org}/suspend", { params: { path: { org } }, body: { reason } })));
	}

	unsuspendOrg(org: string): Promise<boolean> {
		return this.#run(`org:${org}`, () => unwrap(api.POST("/v1/admin/public-hosting/orgs/{org}/unsuspend", { params: { path: { org } } })));
	}

	saveLimits(): Promise<boolean> {
		if (LIMIT_FIELDS.some((f) => this.limitError(f.key))) return Promise.resolve(false);
		const body = Object.fromEntries(LIMIT_FIELDS.map((f) => [f.key, Math.round(Number(this.limits[f.key]) * scale(f.unit))]));
		this.limits = {};
		return this.#run("limits", () => unwrap(api.PUT("/v1/admin/public-hosting/limits", { body })));
	}
}

/** `1.2 GB`, `340 MB`, `12 KB`. */
export function bytesText(n: number): string {
	if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
	if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MB`;
	return `${Math.round(n / 1024)} KB`;
}
