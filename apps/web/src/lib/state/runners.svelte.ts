import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { updateKind } from "@yard/shared";
import type { components } from "@yard/shared/client";
import { errorText } from "#lib/format/nav.ts";
import type { QueueScope, RunnerLoadSettings } from "#lib/runners/load.svelte.ts";

export type Runner = components["schemas"]["Runner"];
export type CreatedRunner = components["schemas"]["CreatedRunner"];
export type RotatedRunnerToken = components["schemas"]["RotatedRunnerToken"];
export type RunnerReleases = components["schemas"]["RunnerReleases"];
export type RunnerUpdateStarted = components["schemas"]["RunnerUpdateStarted"];
export type RunnerUpdateResult = components["schemas"]["RunnerUpdateResult"];
export type RunnerBusy = components["schemas"]["RunnerBusy"];

const BUSY_WHAT: Record<RunnerBusy["work"][number]["kind"], string> = { turn: "Agent turn", cli: "Terminal", background: "Background work", screenshot: "Screenshot", export: "File export" };

/** What a runner update stops, as the confirmation lists it: the project (or the workspace), what runs, and for how long. */
export function busyRows(busy: RunnerBusy, now = Date.now(), orgSlug?: string): { title: string; what: string; since: string; href?: string }[] {
	return busy.work.map((item) => {
		const minutes = Math.max(0, Math.round((now - Date.parse(item.since)) / 60_000));
		return {
			title: item.project ? item.project.title : item.workspace ? `${item.workspace.name}${item.kind === "turn" ? ", workspace chat" : ""}` : "A workspace",
			what: BUSY_WHAT[item.kind],
			since: minutes < 1 ? "just started" : minutes < 60 ? `for ${minutes} min` : `for ${Math.floor(minutes / 60)} h ${minutes % 60} min`,
			href: busyHref(item, orgSlug),
		};
	});
}

/** The chat a busy item runs in: its project's page, or the workspace's for its own chat. Only when the chat is known. */
function busyHref(item: RunnerBusy["work"][number], orgSlug: string | undefined): string | undefined {
	if (!orgSlug || !item.chatId || !item.workspace) return undefined;
	const base = `/${orgSlug}/w/${item.workspace.slug}`;
	return item.project ? `${base}/c/${item.project.slug}` : base;
}

/** How an update is asked for: now (refused while busy), when idle (waits for the work to end), or stopping what runs. */
export type UpdateMode = "now" | "idle" | "force";

/** What a 409 `runner_busy` carries: the work, as `/busy` lists it. */
export function busyOf(err: unknown): RunnerBusy | null {
	if (!(err instanceof ApiRequestError) || err.code !== "runner_busy") return null;
	const body = err.body as Partial<RunnerBusy> | undefined;
	return { work: body?.work ?? [], hidden: body?.hidden ?? 0, listed: body?.listed ?? (body?.work?.length ?? 0) > 0, whenIdle: body?.whenIdle ?? false, version: body?.version ?? null };
}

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
	if (runner.updatePending) return `Updates to ${latest} when idle`;
	return `${kind === "major" ? "New major version" : "Update available"}: ${runner.version} to ${latest}${runner.online ? "" : ". Run yard update on it"}`;
}

/**
 * What to tell an admin when a runner was deployed from an older `runner-compose.yml` than the one this API serves;
 * null when it is current or was not deployed from the file. Updating the runner does not change the file around it,
 * so this one is done by hand: redeploy with the new file.
 */
export function runnerComposeNotice(runner: Runner, latest: number | null | undefined): string | null {
	const deployed = runner.capabilities?.composeFile;
	if (deployed == null || !latest || deployed >= latest) return null;
	return `New Docker Compose file: version ${latest}, this runner was deployed from version ${deployed}. Redeploy it with the new runner-compose.yml (Update only replaces the runner inside the container)`;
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
			this.releases = { latest: null, installScript: { sh: "", ps1: "" }, composeFile: "", composeVersion: 0 };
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

	/** Registers a runner. Its setup token is in the result, and `setup` shows it again until a machine has connected. */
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

	/**
	 * The setup steps of a runner no machine has connected yet, with its setup token. Null when it cannot be read; a
	 * runner that has connected meanwhile is read again, so its settings show instead.
	 */
	async setup(id: string): Promise<CreatedRunner | null> {
		const org = this.orgId();
		if (!org) return null;
		this.error = null;
		try {
			return this.#personal(id) ? await unwrap(api.GET("/v1/me/runners/{id}/setup", { params: { path: { id } } })) : await unwrap(api.GET("/v1/orgs/{org}/runners/{id}/setup", { params: { path: { org, id } } }));
		} catch (err) {
			this.error = errorText(err);
			if (err instanceof ApiRequestError && err.status === 409) void this.load();
			return null;
		}
	}

	/** A new token for one of the organization's runners; the old one stops working. A runner that could not take it is set up again: the result carries a new setup token. */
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

	/** A runner whose update waits for a yes: what it would stop. */
	confirmUpdate = $state.raw<{ id: string; busy: RunnerBusy } | null>(null);
	/** The runner whose update request is on its way. */
	updateBusy = $state<string | null>(null);
	/** Which choice of the update confirmation is in flight ("Update when idle" or "Stop and update"). */
	updateMode = $state<"idle" | "force" | null>(null);

	/** What runs on the runner now, as the caller may see it; null when it cannot be read. */
	async busy(id: string): Promise<RunnerBusy | null> {
		const org = this.orgId();
		if (!org) return null;
		try {
			return this.#personal(id) ? await unwrap(api.GET("/v1/me/runners/{id}/busy", { params: { path: { id } } })) : await unwrap(api.GET("/v1/orgs/{org}/runners/{id}/busy", { params: { path: { org, id } } }));
		} catch {
			return null;
		}
	}

	/**
	 * Update, from its button: with something running on the runner (or a runner too old to say), the confirmation opens
	 * first (`confirmUpdate`, answering "confirm"); otherwise it updates.
	 */
	async requestUpdate(id: string): Promise<RunnerUpdateResult | "confirm" | null> {
		const busy = await this.busy(id);
		if (busy && (busy.work.length > 0 || busy.hidden > 0)) {
			this.confirmUpdate = { id, busy };
			return "confirm";
		}
		return this.update(id);
	}

	/**
	 * Asks an online runner to install the newest build; it drops off for a moment and comes back on it. `force`: "Stop
	 * and update", once the person saw what stops; the interrupted agent turns carry on by themselves afterwards. `idle`:
	 * "Update when idle", the runner installs once its work ends (it answers `{ pending: true }` at once). A runner that
	 * is busy (or turned busy meanwhile) opens the confirmation instead (answering "confirm").
	 */
	async update(id: string, mode: UpdateMode = "now"): Promise<RunnerUpdateResult | "confirm" | null> {
		const org = this.orgId();
		if (!org) return null;
		this.error = null;
		const body = { force: mode === "force", whenIdle: mode === "idle" };
		try {
			const result = this.#personal(id)
				? await unwrap(api.POST("/v1/me/runners/{id}/update", { params: { path: { id } }, body }))
				: await unwrap(api.POST("/v1/orgs/{org}/runners/{id}/update", { params: { path: { org, id } }, body }));
			if ("pending" in result) this.runners = this.runners.map((r) => (r.id === id ? { ...r, updatePending: true } : r));
			else this.updating = { ...this.updating, [id]: { to: result.to, since: Date.now() } };
			this.confirmUpdate = null;
			return result;
		} catch (err) {
			const busy = mode === "now" ? busyOf(err) : null;
			if (busy) {
				// The 409 lists the work; an older runner's empty list is asked again, which says it cannot list it.
				this.confirmUpdate = { id, busy: busy.work.length || busy.hidden ? busy : ((await this.busy(id)) ?? busy) };
				return "confirm";
			}
			this.error = err instanceof ApiRequestError && err.code === "runner_update_unsupported" ? "This runner predates updates from the app. Run yard update on its machine once." : errorText(err);
			return null;
		}
	}

	/** The runner whose restart request is on its way. */
	restartBusy = $state<string | null>(null);

	/**
	 * Restarts an online runner on the build it has; it drops off for a moment and comes back. A busy runner refuses
	 * (`runner_busy`) unless `force`, so the caller asks `busy` first and confirms with the person.
	 */
	async restart(id: string, force = false): Promise<boolean> {
		const org = this.orgId();
		if (!org) return false;
		this.error = null;
		const body = { force };
		try {
			if (this.#personal(id)) await unwrap(api.POST("/v1/me/runners/{id}/restart", { params: { path: { id } }, body }));
			else await unwrap(api.POST("/v1/orgs/{org}/runners/{id}/restart", { params: { path: { org, id } }, body }));
			return true;
		} catch (err) {
			this.error = err instanceof ApiRequestError && err.code === "runner_restart_unsupported" ? "This runner cannot be restarted from the app yet. Update it once first." : errorText(err);
			return false;
		}
	}

	/** Drops an update that waits for the runner to be idle. */
	async cancelUpdate(id: string): Promise<boolean> {
		const org = this.orgId();
		if (!org) return false;
		this.error = null;
		try {
			const updated = this.#personal(id) ? await unwrap(api.POST("/v1/me/runners/{id}/cancel-update", { params: { path: { id } } })) : await unwrap(api.POST("/v1/orgs/{org}/runners/{id}/cancel-update", { params: { path: { org, id } } }));
			this.runners = this.runners.map((r) => (r.id === id ? updated : r));
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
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
