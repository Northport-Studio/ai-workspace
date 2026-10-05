import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { updateKind } from "@yard/shared";
import type { components } from "@yard/shared/client";
import { errorText } from "./nav.ts";
import type { QueueScope, RunnerLoadSettings } from "#lib/runners/load.svelte.ts";

export type Runner = components["schemas"]["Runner"];
export type CreatedRunner = components["schemas"]["CreatedRunner"];
export type RotatedRunnerToken = components["schemas"]["RotatedRunnerToken"];
export type RunnerReleases = components["schemas"]["RunnerReleases"];
export type RunnerReleaseFile = components["schemas"]["RunnerReleaseFile"];
export type RunnerUpdateStarted = components["schemas"]["RunnerUpdateStarted"];

/** What a runner runs at once when nothing else is set (`RUNNER_AGENT_CONCURRENCY` on the machine changes it). */
export const DEFAULT_AGENT_CONCURRENCY = 4;

/** What was typed into an "agents at once" field: a number from 1 to 64, null for empty (the runner's own setting), or undefined when it is neither. */
export function parseAgentConcurrency(text: string): number | null | undefined {
	const value = text.trim();
	if (!value) return null;
	const n = Number(value);
	return /^\d+$/.test(value) && n >= 1 && n <= 64 ? n : undefined;
}

/** How long a runner gets to come back on the new build before the update counts as stuck. */
const UPDATE_GRACE_MS = 5 * 60_000;

/** `macOS (Apple silicon)`, `Linux (x64)`, `Windows (x64)`. */
export function releaseLabel(file: RunnerReleaseFile): string {
	const os = file.os === "darwin" ? "macOS" : file.os === "linux" ? "Linux" : "Windows";
	const arch = file.os === "darwin" ? (file.arch === "arm64" ? "Apple silicon" : "Intel") : file.arch;
	return `${os} (${arch})`;
}

export function fileSize(bytes: number): string {
	return `${(bytes / 2 ** 20).toFixed(0)} MB`;
}

/** `Linux · 32 CPU · 128 GB · RTX 4090`, or a hint while a runner has never connected. */
export function runnerSpec(runner: Runner): string {
	const caps = runner.capabilities;
	if (!caps) return "Waiting for its first connection";
	const os = caps.os === "linux" ? "Linux" : caps.os === "darwin" ? "macOS" : caps.os;
	const parts = [os, `${caps.cpus} CPU`, `${Math.round(caps.memBytes / 2 ** 30)} GB`];
	if (caps.gpu.length) parts.push(caps.gpu[0]!.replace(/^NVIDIA\s+(GeForce\s+)?/i, ""));
	// The process driver is direct mode: workspaces run on the machine itself, with no container around them.
	if (caps.driver === "process") parts.push("direct · not containerized");
	if (runner.version) parts.push(`v${runner.version}`);
	return parts.join(" · ");
}

/**
 * What to tell an admin when a runner is behind the newest build this API serves; null when it is current or never
 * connected. An online runner has an Update button beside it, so the command is only spelled out for an offline one.
 */
export function runnerUpdateNotice(runner: Runner, latest: string | null | undefined, updatingTo?: string | null): string | null {
	if (updatingTo && runner.version !== updatingTo) return `Updating to ${updatingTo}… it reconnects in a moment`;
	const kind = updateKind(runner.version, latest);
	if (!kind) return null;
	return `${kind === "major" ? "New major version" : "Update available"}: ${runner.version} → ${latest}${runner.online ? "" : " · run: yard update"}`;
}

/** The runners an organization can use: its own, the official ones, and the signed-in person's personal ones. */
export class RunnersState {
	runners = $state<Runner[]>([]);
	loaded = $state(false);
	/** Downloadable runner builds served by this API; null until loaded, `latest` null when it serves none. */
	releases = $state<RunnerReleases | null>(null);
	error = $state<string | null>(null);
	/** Updates asked for and not yet seen through, by runner id: the build it is installing and when it was asked. */
	updating = $state<Record<string, { to: string; since: number }>>({});
	/** Set when a runner did not come back on its new build in time; the page shows it once and clears it. */
	stuck = $state<string | null>(null);
	#timer: ReturnType<typeof setInterval> | null = null;
	#reload: ReturnType<typeof setTimeout> | null = null;
	#seq = 0;

	constructor(private readonly orgId: () => string | undefined) {}

	get online(): Runner[] {
		return this.runners.filter((r) => r.online);
	}

	/** Personal runners are the person's own and managed under `/v1/me/runners`, whatever organization is open. */
	#personal(id: string): boolean {
		return this.runners.find((r) => r.id === id)?.kind === "personal";
	}

	async load(): Promise<void> {
		const org = this.orgId();
		if (!org) return;
		const seq = ++this.#seq;
		try {
			const { runners } = await unwrap(api.GET("/v1/orgs/{org}/runners", { params: { path: { org } } }));
			// A reading that left before a newer one must not put an old online state back.
			if (seq !== this.#seq) return;
			this.runners = runners;
			this.error = null;
			this.#settleUpdates();
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	/** Forgets updates that landed (the runner reports the new version) or ran out of time. */
	#settleUpdates(): void {
		const ids = Object.keys(this.updating);
		if (!ids.length) return;
		const next: typeof this.updating = {};
		for (const id of ids) {
			const pending = this.updating[id]!;
			const runner = this.runners.find((r) => r.id === id);
			if (!runner || runner.version === pending.to) continue;
			if (Date.now() - pending.since > UPDATE_GRACE_MS) {
				this.stuck = `${runner.name} did not come back on ${pending.to}. Check its logs: yard runner service logs`;
				continue;
			}
			next[id] = pending;
		}
		this.updating = next;
	}

	async loadReleases(): Promise<void> {
		try {
			this.releases = await unwrap(api.GET("/v1/runner/releases"));
		} catch {
			this.releases = { latest: null, installScript: { sh: "", ps1: "" }, composeFile: "" };
		}
	}

	/**
	 * Keeps the list fresh while a page is open: a runner that connects or drops flips at once (the org channel's
	 * `runner.status`), and a reading follows for what came with it (version, last seen, hardware). The poll stays
	 * as the fallback for a socket that is down. Returns the stop function.
	 */
	watch(everyMs = 5000): () => void {
		const org = this.orgId();
		void this.load();
		this.#timer = setInterval(() => void this.load(), everyMs);
		let off = () => {};
		if (org) {
			hub.start();
			off = hub.subscribe(`org:${org}`, (event) => {
				if (event.name !== "runner.status") return;
				this.apply(event.payload as { runnerId?: string; online?: boolean });
			});
		}
		return () => {
			off();
			if (this.#timer) clearInterval(this.#timer);
			this.#timer = null;
			if (this.#reload) clearTimeout(this.#reload);
			this.#reload = null;
		};
	}

	/** A `runner.status` event: the row flips right away, then the list is read again for the rest. */
	apply(payload: { runnerId?: string; online?: boolean }): void {
		const { runnerId, online } = payload;
		if (runnerId && typeof online === "boolean") {
			// Whatever reading is on its way was taken before this: it must not undo the flip.
			this.#seq++;
			const now = new Date().toISOString();
			this.runners = this.runners.map((r) => (r.id === runnerId ? { ...r, online, lastSeenAt: online || r.online ? now : r.lastSeenAt } : r));
		}
		if (this.#reload) return;
		this.#reload = setTimeout(() => {
			this.#reload = null;
			void this.load();
		}, 250);
	}

	/** Registers a runner. The token in the result is shown once. */
	async register(name: string, personal = false): Promise<CreatedRunner | null> {
		const org = this.orgId();
		if (!org) return null;
		this.error = null;
		try {
			const created = personal ? await unwrap(api.POST("/v1/me/runners", { body: { name } })) : await unwrap(api.POST("/v1/orgs/{org}/runners", { params: { path: { org } }, body: { name } }));
			this.runners = [...this.runners, created.runner];
			return created;
		} catch (err) {
			this.error = errorText(err);
			return null;
		}
	}

	/** A new token for one of the organization's runners; the old one stops working. The result is shown once. */
	async rotateToken(id: string): Promise<RotatedRunnerToken | null> {
		const org = this.orgId();
		if (!org) return null;
		this.error = null;
		try {
			const rotated = this.#personal(id) ? await unwrap(api.POST("/v1/me/runners/{id}/rotate-token", { params: { path: { id } } })) : await unwrap(api.POST("/v1/orgs/{org}/runners/{id}/rotate-token", { params: { path: { org, id } } }));
			this.runners = this.runners.map((r) => (r.id === id ? rotated.runner : r));
			return rotated;
		} catch (err) {
			this.error = errorText(err);
			return null;
		}
	}

	/** Asks an online runner to install the newest build; it drops off for a moment and comes back on it. */
	async update(id: string): Promise<RunnerUpdateStarted | null> {
		const org = this.orgId();
		if (!org) return null;
		this.error = null;
		try {
			const started = await unwrap(api.POST("/v1/orgs/{org}/runners/{id}/update", { params: { path: { org, id } } }));
			this.updating = { ...this.updating, [id]: { to: started.to, since: Date.now() } };
			return started;
		} catch (err) {
			this.error = errorText(err);
			return null;
		}
	}

	/** Approve or reject the other machine a runner connected from, or forget its machine (reset). */
	async decideDevice(id: string, action: "approve" | "reject" | "reset"): Promise<boolean> {
		const org = this.orgId();
		if (!org) return false;
		this.error = null;
		try {
			const path = { org, id };
			const updated = this.#personal(id)
				? action === "approve"
					? await unwrap(api.POST("/v1/me/runners/{id}/device/approve", { params: { path: { id } } }))
					: action === "reject"
						? await unwrap(api.POST("/v1/me/runners/{id}/device/reject", { params: { path: { id } } }))
						: await unwrap(api.POST("/v1/me/runners/{id}/device/reset", { params: { path: { id } } }))
				: action === "approve"
					? await unwrap(api.POST("/v1/orgs/{org}/runners/{id}/device/approve", { params: { path } }))
					: action === "reject"
						? await unwrap(api.POST("/v1/orgs/{org}/runners/{id}/device/reject", { params: { path } }))
						: await unwrap(api.POST("/v1/orgs/{org}/runners/{id}/device/reset", { params: { path } }));
			this.runners = this.runners.map((r) => (r.id === id ? updated : r));
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		}
	}

	/** The runner's own https address (null clears it), or a fresh check of it. */
	async setDirect(id: string, url: string | null | "verify"): Promise<boolean> {
		const org = this.orgId();
		if (!org) return false;
		this.error = null;
		try {
			const path = { org, id };
			const updated = this.#personal(id)
				? url === "verify"
					? await unwrap(api.POST("/v1/me/runners/{id}/direct/verify", { params: { path: { id } } }))
					: url === null
						? await unwrap(api.DELETE("/v1/me/runners/{id}/direct", { params: { path: { id } } }))
						: await unwrap(api.PUT("/v1/me/runners/{id}/direct", { params: { path: { id } }, body: { url } }))
				: url === "verify"
					? await unwrap(api.POST("/v1/orgs/{org}/runners/{id}/direct/verify", { params: { path } }))
					: url === null
						? await unwrap(api.DELETE("/v1/orgs/{org}/runners/{id}/direct", { params: { path } }))
						: await unwrap(api.PUT("/v1/orgs/{org}/runners/{id}/direct", { params: { path }, body: { url } }));
			this.runners = this.runners.map((r) => (r.id === id ? updated : r));
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		}
	}

	/** Whether people other than the owner may edit what a personal runner hosts (they can always view it). */
	async setOthersCanEdit(id: string, othersCanEdit: boolean): Promise<boolean> {
		this.error = null;
		try {
			const updated = await unwrap(api.PATCH("/v1/me/runners/{id}", { params: { path: { id } }, body: { othersCanEdit } }));
			this.runners = this.runners.map((r) => (r.id === id ? updated : r));
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		}
	}

	/** How many agent turns the runner runs at once (null: the runner's own setting). Turns that were waiting and now fit start. */
	async setAgentConcurrency(id: string, agentConcurrency: number | null): Promise<boolean> {
		const org = this.orgId();
		if (!org) return false;
		this.error = null;
		try {
			const updated = this.#personal(id)
				? await unwrap(api.PATCH("/v1/me/runners/{id}", { params: { path: { id } }, body: { agentConcurrency } }))
				: await unwrap(api.PATCH("/v1/orgs/{org}/runners/{id}", { params: { path: { org, id } }, body: { agentConcurrency } }));
			this.runners = this.runners.map((r) => (r.id === id ? updated : r));
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		}
	}

	/** The load gate's settings (when turns wait for the machine's load). They apply on the runner at once. */
	async setLoad(id: string, load: RunnerLoadSettings): Promise<boolean> {
		const org = this.orgId();
		if (!org) return false;
		this.error = null;
		try {
			const updated = this.#personal(id)
				? await unwrap(api.PATCH("/v1/me/runners/{id}", { params: { path: { id } }, body: { load } }))
				: await unwrap(api.PATCH("/v1/orgs/{org}/runners/{id}", { params: { path: { org, id } }, body: { load } }));
			this.runners = this.runners.map((r) => (r.id === id ? updated : r));
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		}
	}

	/** Where a runner's queue is read from by its manager: their own personal runner, or the organization's. */
	queueScope(id: string): QueueScope | null {
		const org = this.orgId();
		if (this.#personal(id)) return { kind: "me", id };
		return org ? { kind: "org", org, id } : null;
	}

	async remove(id: string): Promise<boolean> {
		const org = this.orgId();
		if (!org) return false;
		this.error = null;
		try {
			if (this.#personal(id)) await unwrap(api.DELETE("/v1/me/runners/{id}", { params: { path: { id } } }));
			else await unwrap(api.DELETE("/v1/orgs/{org}/runners/{id}", { params: { path: { org, id } } }));
			this.runners = this.runners.filter((r) => r.id !== id);
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		}
	}
}
