import { api, unwrap } from "#lib/api.ts";
import type { components } from "@yard/shared/client";
import { errorText } from "#lib/format/nav.ts";

export type RunnerLoadSettings = components["schemas"]["RunnerLoadSettings"];
export type RunnerQueue = components["schemas"]["RunnerQueue"];
export type RunnerQueueEntry = components["schemas"]["RunnerQueueEntry"];

/** Which runner a queue is read from, and who asks: an org admin, the owner of a personal runner, an instance admin, or a workspace member (read only, that workspace's turns). */
export type QueueScope = { kind: "org"; org: string; id: string } | { kind: "me"; id: string } | { kind: "admin"; id: string } | { kind: "workspace"; ws: string };

const whole = (text: string, min: number, max: number): number | undefined => {
	const value = text.trim();
	const n = Number(value);
	return /^\d+$/.test(value) && n >= min && n <= max ? n : undefined;
};

/**
 * The load settings being typed in a runner's settings. Each field is text, as typed; `patch` is what changed, or
 * undefined while a field is not a valid number.
 */
export class LoadForm {
	cpu = $state("");
	memory = $state("");
	hysteresis = $state("");
	maxWait = $state("");
	busyIdle = $state("");
	autoPause = $state(true);
	#saved = $state.raw<RunnerLoadSettings | null>(null);

	constructor(saved: RunnerLoadSettings) {
		this.#saved = saved;
		this.reset(saved);
	}

	reset(saved: RunnerLoadSettings): void {
		this.#saved = saved;
		this.cpu = String(saved.cpuThreshold);
		this.memory = String(saved.memoryThreshold);
		this.hysteresis = String(saved.hysteresis);
		this.maxWait = saved.maxQueueWaitMinutes === null ? "" : String(saved.maxQueueWaitMinutes);
		this.busyIdle = String(saved.busyIdleMinutes);
		this.autoPause = saved.autoPauseIdleBoxes;
	}

	readonly errors = $derived({
		cpu: whole(this.cpu, 10, 100) === undefined ? "10 to 100" : undefined,
		memory: whole(this.memory, 10, 100) === undefined ? "10 to 100" : undefined,
		hysteresis: whole(this.hysteresis, 0, 50) === undefined ? "0 to 50" : undefined,
		maxWait: this.maxWait.trim() && whole(this.maxWait, 1, 10_080) === undefined ? "Minutes, or empty for no limit" : undefined,
		busyIdle: whole(this.busyIdle, 1, 1440) === undefined ? "1 to 1440 minutes" : undefined,
	});

	/** The settings as typed; undefined while one is not valid. */
	readonly value = $derived.by((): RunnerLoadSettings | undefined => {
		if (Object.values(this.errors).some(Boolean)) return undefined;
		return {
			cpuThreshold: Number(this.cpu),
			memoryThreshold: Number(this.memory),
			hysteresis: Number(this.hysteresis),
			maxQueueWaitMinutes: this.maxWait.trim() ? Number(this.maxWait) : null,
			autoPauseIdleBoxes: this.autoPause,
			busyIdleMinutes: Number(this.busyIdle),
		};
	});

	readonly dirty = $derived(!!this.value && JSON.stringify(this.value) !== JSON.stringify(this.#saved));
}

/** One runner's queue: what runs, waits, is held for AI usage, and failed; and "Retry all failed". */
export class RunnerQueueState {
	queue = $state<RunnerQueue | null>(null);
	loading = $state(false);
	retrying = $state(false);
	error = $state<string | null>(null);

	constructor(readonly scope: QueueScope) {}

	async load(): Promise<void> {
		this.loading = true;
		this.error = null;
		try {
			const s = this.scope;
			this.queue =
				s.kind === "org"
					? await unwrap(api.GET("/v1/orgs/{org}/runners/{id}/queue", { params: { path: { org: s.org, id: s.id } } }))
					: s.kind === "me"
						? await unwrap(api.GET("/v1/me/runners/{id}/queue", { params: { path: { id: s.id } } }))
						: s.kind === "admin"
							? await unwrap(api.GET("/v1/admin/runners/{id}/queue", { params: { path: { id: s.id } } }))
							: await unwrap(api.GET("/v1/workspaces/{ws}/runner-queue", { params: { path: { ws: s.ws } } }));
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loading = false;
		}
	}

	/** Queues every failed chat and project again; they then run in queue order. Answers how many, or null on failure. */
	async retryAll(): Promise<{ chats: number; projects: number } | null> {
		this.retrying = true;
		this.error = null;
		try {
			const s = this.scope;
			const result =
				s.kind === "org"
					? await unwrap(api.POST("/v1/orgs/{org}/runners/{id}/retry-failed", { params: { path: { org: s.org, id: s.id } }, body: {} }))
					: s.kind === "me"
						? await unwrap(api.POST("/v1/me/runners/{id}/retry-failed", { params: { path: { id: s.id } }, body: {} }))
						: s.kind === "admin"
							? await unwrap(api.POST("/v1/admin/runners/{id}/retry-failed", { params: { path: { id: s.id } }, body: {} }))
							: await unwrap(api.POST("/v1/workspaces/{ws}/retry-failed", { params: { path: { ws: s.ws } } }));
			await this.load();
			return result;
		} catch (err) {
			this.error = errorText(err);
			return null;
		} finally {
			this.retrying = false;
		}
	}
}

/** "Retried 3 chats and 1 project", for a toast. */
export function retriedText(result: { chats: number; projects: number }): string {
	const parts = [result.chats ? `${result.chats} chat${result.chats === 1 ? "" : "s"}` : null, result.projects ? `${result.projects} project${result.projects === 1 ? "" : "s"}` : null].filter(Boolean);
	return parts.length ? `Queued again: ${parts.join(" and ")}. They run in turn.` : "Nothing had failed.";
}
