/**
 * Making a runner official (docs/runner.md, Promoting a runner): the "Make official" form an instance admin fills in
 * on an org or personal runner, and the Admin → Runners side that lists the requests and confirms or declines them.
 */
import { plural } from "@yard/shared";
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export type RunnerPromotion = components["schemas"]["RunnerPromotion"];
export type RunnerPromotionResult = components["schemas"]["RunnerPromotionResult"];
export type PromotionHosting = components["schemas"]["RunnerPromotionHosting"];
export type PromotionTier = "standard" | "pro";

/** Which runner the form is for: an org's (under its org) or the caller's own personal one. */
export type PromotionScope = { kind: "org"; org: string; id: string } | { kind: "me"; id: string };

export const HOSTING_CHOICES: { value: PromotionHosting; label: string; hint: string }[] = [
	{ value: "keep", label: "Keep hosting", hint: "Its apps keep running and keep their addresses. It hosts for every organization its tier allows (official hosting)." },
	{ value: "off", label: "Turn hosting off", hint: "Its apps stop with their data kept and start on another computer next time. Its domains and published ports are removed." },
	{ value: "edge", label: "Make it the public edge", hint: "It forwards free subdomains and runs no apps. Only while nothing runs on it and no other computer is the edge." },
];

/** The submit form on a runner's settings, and its open request. */
export class PromotionForm {
	tier = $state<PromotionTier>("standard");
	hosting = $state<PromotionHosting>("keep");
	/** Domains that go back to the org (or owner); the rest become the instance's. */
	released = $state<string[]>([]);
	note = $state("");
	busy = $state<"submit" | "withdraw" | null>(null);
	error = $state<string | null>(null);

	constructor(private readonly scope: () => PromotionScope | null) {}

	toggleDomain(domain: string, giveBack: boolean): void {
		this.released = giveBack ? [...new Set([...this.released, domain])] : this.released.filter((d) => d !== domain);
	}

	async submit(): Promise<boolean> {
		const s = this.scope();
		if (!s) return false;
		const body = { tier: this.tier, hosting: this.hosting, releaseDomains: this.hosting === "off" ? [] : this.released, note: this.note.trim() || null };
		return this.#run("submit", () =>
			s.kind === "org" ? unwrap(api.POST("/v1/orgs/{org}/runners/{id}/promotion", { params: { path: { org: s.org, id: s.id } }, body })) : unwrap(api.POST("/v1/me/runners/{id}/promotion", { params: { path: { id: s.id } }, body })),
		);
	}

	async withdraw(): Promise<boolean> {
		const s = this.scope();
		if (!s) return false;
		return this.#run("withdraw", () => (s.kind === "org" ? unwrap(api.DELETE("/v1/orgs/{org}/runners/{id}/promotion", { params: { path: { org: s.org, id: s.id } } })) : unwrap(api.DELETE("/v1/me/runners/{id}/promotion", { params: { path: { id: s.id } } }))));
	}

	async #run(kind: "submit" | "withdraw", call: () => Promise<unknown>): Promise<boolean> {
		this.busy = kind;
		this.error = null;
		try {
			await call();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}
}

/** One request being confirmed in Admin → Runners: what the admin may still change before Confirm. */
export class ConfirmForm {
	tier = $state<PromotionTier>("standard");
	hosting = $state<PromotionHosting>("keep");
	name = $state("");
	released = $state<string[]>([]);

	constructor(readonly promotion: RunnerPromotion) {
		this.tier = promotion.tier;
		this.hosting = promotion.hosting;
		this.name = promotion.runner.name;
		this.released = [...promotion.releaseDomains];
	}

	toggleDomain(domain: string, giveBack: boolean): void {
		this.released = giveBack ? [...new Set([...this.released, domain])] : this.released.filter((d) => d !== domain);
	}

	/** Domains each way, as confirming with these choices would leave them. */
	get domains(): { kept: string[]; released: string[] } {
		const all = this.promotion.preview.domains.map((d) => d.domain);
		if (this.hosting === "off") return { kept: [], released: all };
		return { kept: all.filter((d) => !this.released.includes(d)), released: all.filter((d) => this.released.includes(d)) };
	}

	/** Why Confirm cannot go through as chosen, said before the admin presses it. */
	get blocker(): string | null {
		const p = this.promotion.preview;
		if (!/^[a-z0-9][a-z0-9-]{1,62}$/.test(this.name.trim())) return "A name of lowercase letters, numbers and dashes.";
		if (p.nameTaken && this.name.trim() === this.promotion.runner.name) return `An official computer is called ${this.promotion.runner.name} already: give this one another name.`;
		if (this.hosting === "edge" && p.edgeTaken) return "Another computer is the public edge already.";
		if (this.hosting === "edge" && p.runningApps > 0) return `It runs ${plural(p.runningApps, "app")}: the edge runs none. Keep hosting or turn it off.`;
		return null;
	}

	get body() {
		const name = this.name.trim();
		return { tier: this.tier, hosting: this.hosting, releaseDomains: this.hosting === "off" ? [] : this.released, ...(name !== this.promotion.runner.name ? { name } : {}) };
	}
}

/** Admin → Runners: the open requests, and Confirm / Decline on each. */
export class PromotionRequests {
	list = $state.raw<RunnerPromotion[] | null>(null);
	busy = $state<string | null>(null);
	error = $state<string | null>(null);

	async load(): Promise<void> {
		try {
			this.list = (await unwrap(api.GET("/v1/admin/runner-promotions"))).promotions;
		} catch (err) {
			this.error = errorText(err);
		}
	}

	async confirm(form: ConfirmForm): Promise<RunnerPromotionResult | null> {
		this.busy = `confirm:${form.promotion.id}`;
		this.error = null;
		try {
			const result = await unwrap(api.POST("/v1/admin/runner-promotions/{id}/confirm", { params: { path: { id: form.promotion.id } }, body: form.body }));
			await this.load();
			return result;
		} catch (err) {
			this.error = errorText(err);
			return null;
		} finally {
			this.busy = null;
		}
	}

	async decline(p: RunnerPromotion): Promise<boolean> {
		this.busy = `decline:${p.id}`;
		this.error = null;
		try {
			await unwrap(api.POST("/v1/admin/runner-promotions/{id}/decline", { params: { path: { id: p.id } } }));
			await this.load();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}
}
