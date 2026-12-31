/**
 * One machine's run settings in Settings → Machines (`?machine=<id>`): hosting (its own domain, TLS, how many apps,
 * free subdomains), how many agents run on it at once, its direct address, and rotating its token (the new token is
 * shown once). A machine is a runner (the same id): these read the runner (`GET /v1/orgs/{org}/runners`, the org's
 * and the caller's own) and write the runner routes, the personal ones under `/v1/me/runners`. Official machines and
 * other people's are not in that list, so the detail shows no run settings for them.
 */
import { plural } from "@yard/shared";
import type { MachineRow } from "./machines.svelte.ts";
import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
import { DEFAULT_AGENT_CONCURRENCY, RunnersState, type RotatedRunnerToken, type Runner } from "#lib/state/runners.svelte.ts";
import { RunnerHostingState, type HostingScope } from "#lib/state/runner-hosting.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/** "Agents at once": the machine's own setting, or a number. */
export const CONCURRENCY_CHOICES = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 64];

export function concurrencyOptions(current: number | null): { value: string; label: string }[] {
	const numbers = [...new Set([...CONCURRENCY_CHOICES, ...(current === null ? [] : [current])])].sort((a, b) => a - b);
	return [{ value: "", label: `The machine's own (${DEFAULT_AGENT_CONCURRENCY})` }, ...numbers.map((n) => ({ value: String(n), label: n === 1 ? "1 agent" : `${n} agents` }))];
}

export const DIRECT_STATUS: Record<NonNullable<Runner["direct"]>["status"], { label: string; tone: "success" | "warning" | "danger" | "neutral" }> = {
	unverified: { label: "Not checked yet", tone: "neutral" },
	ok: { label: "Reachable", tone: "success" },
	unreachable: { label: "Unreachable", tone: "danger" },
};

/** The hosting row's line: off, or the domain and its state, and free subdomains. */
export function hostingSummary(h: Runner["hosting"]): string {
	if (!h.enabled) return "Off: apps on this machine are not served from it";
	const parts = [h.domain ? `${h.domain} (${h.domainStatus === "verified" ? "verified" : h.domainStatus === "failed" ? "not verified" : "waiting for its DNS record"})` : "No domain of its own"];
	if (h.publicSubdomains) parts.push("free subdomains");
	if (!h.acceptsWorkspaces) parts.push("hosting only");
	return parts.join(" · ");
}

/** What the token row says: when it was last rotated, and by whom. */
export function tokenSummary(token: Runner["token"], when: (iso: string) => string): string {
	if (!token) return "Not rotated since the machine joined";
	return `Rotated ${when(token.rotatedAt)}${token.rotatedBy ? ` by ${token.rotatedBy.name}` : ""}`;
}

/** What to do on the machine once a token is rotated. */
export function rotatedNote(rotated: Pick<RotatedRunnerToken, "delivered" | "fromEnv">): string {
	if (rotated.delivered && rotated.fromEnv) return "The machine took the new token and stays connected. It reads its token from RUNNER_TOKEN: update that variable when convenient.";
	if (rotated.delivered) return "The machine was online and saved the new token: nothing to do on it.";
	return "The machine was offline: the old token no longer works. Run the command below on it to connect it again.";
}

export function hostingScopeOf(runner: Pick<Runner, "id" | "kind">, org: string): HostingScope {
	return runner.kind === "personal" ? { kind: "me", id: runner.id } : { kind: "org", org, id: runner.id };
}

export class MachineRunSystem {
	readonly runners: RunnersState;
	/** What is being saved: `agents`, `direct`, `direct-check`, `direct-clear`, `rotate`. */
	busy = $state<string | null>(null);
	/** The direct address being typed, by machine; absent: the saved one shows. */
	directDraft = $state<Record<string, string>>({}); // ui-state: the field
	/** The Hosting dialog: which machine, and its settings once read. */
	hostingFor = $state<string | null>(null);
	hosting = $state.raw<RunnerHostingState | null>(null);
	/** Rotate token: asked (`confirming`), then the new token, shown this once. */
	confirming = $state<string | null>(null);
	rotated = $state.raw<RotatedRunnerToken | null>(null);

	constructor(private readonly orgId: () => string) {
		this.runners = new RunnersState(() => this.orgId() || undefined);
	}

	load = () => this.runners.load();

	/** The runner behind a machine, when the caller manages it. */
	runnerOf(m: Pick<MachineRow, "id" | "canManage" | "scope">): Runner | null {
		if (!m.canManage || m.scope === "official") return null;
		return this.runners.runners.find((r) => r.id === m.id) ?? null;
	}

	directValue(r: Runner): string {
		return this.directDraft[r.id] ?? r.direct?.url ?? "";
	}
	typeDirect = (r: Runner, value: string) => {
		this.directDraft = { ...this.directDraft, [r.id]: value };
	};
	/** The field differs from what is saved, and is worth saving. */
	directDirty(r: Runner): boolean {
		const v = this.directValue(r).trim();
		return v !== (r.direct?.url ?? "") && v.length >= 8;
	}

	async #do(busy: string, work: () => Promise<boolean>, done: string): Promise<boolean> {
		this.busy = busy;
		try {
			const ok = await work();
			toasts.show(ok ? done : (this.runners.error ?? "It was not saved"), ok ? "default" : "error");
			return ok;
		} finally {
			this.busy = null;
		}
	}

	setAgents = (r: Runner, value: string) => {
		const n = value === "" ? null : Number(value);
		return this.#do("agents", () => this.runners.setAgentConcurrency(r.id, n), n === null ? `${r.name} runs as many agents as it says (${DEFAULT_AGENT_CONCURRENCY})` : `${r.name} runs ${plural(n, "agent")} at once`);
	};

	saveDirect = async (r: Runner) => {
		const url = this.directValue(r).trim();
		if (!url) return this.clearDirect(r);
		const ok = await this.#do("direct", () => this.runners.setDirect(r.id, url), "Direct address saved; Yard checks it now");
		if (ok) this.#forgetDraft(r);
		return ok;
	};
	checkDirect = (r: Runner) => this.#do("direct-check", () => this.runners.setDirect(r.id, "verify"), "Direct address checked");
	clearDirect = async (r: Runner) => {
		const ok = await this.#do("direct-clear", () => this.runners.setDirect(r.id, null), "Direct address cleared: browsers reach it through Yard");
		if (ok) this.#forgetDraft(r);
		return ok;
	};
	#forgetDraft(r: Runner) {
		const { [r.id]: _, ...rest } = this.directDraft;
		this.directDraft = rest;
	}

	// ── Hosting ──

	openHosting = (r: Runner) => {
		const scope = hostingScopeOf(r, this.orgId());
		this.hostingFor = r.id;
		this.hosting = new RunnerHostingState(() => scope);
		void this.hosting.load();
	};
	closeHosting = () => {
		this.hostingFor = null;
		this.hosting = null;
	};
	saveHosting = async () => {
		const state = this.hosting;
		if (!state) return false;
		const ok = await state.save();
		if (ok) {
			toasts.show(state.hosting?.enabled ? "Hosting saved" : "Hosting is off");
			await this.runners.load();
		}
		return ok;
	};
	verifyHosting = async () => {
		const state = this.hosting;
		if (!state) return false;
		const ok = await state.verify();
		if (ok) await this.runners.load();
		return ok;
	};

	// ── Token ──

	askRotate = (r: Runner) => {
		this.confirming = r.id;
		this.rotated = null;
	};
	cancelRotate = () => {
		if (this.busy !== "rotate") this.confirming = null;
	};
	rotate = async () => {
		const id = this.confirming;
		if (!id) return;
		this.busy = "rotate";
		try {
			const rotated = await this.runners.rotateToken(id);
			if (rotated) {
				this.rotated = rotated;
				this.confirming = null;
			} else toasts.show(this.runners.error ?? "The token was not rotated", "error");
		} finally {
			this.busy = null;
		}
	};
	/** "I saved it": the token leaves the page. */
	closeRotated = () => {
		this.rotated = null;
	};
	copy = async (text: string) => {
		const ok = await copyText(text);
		toasts.show(ok ? "Copied" : "Could not copy", ok ? "default" : "error");
	};
}
