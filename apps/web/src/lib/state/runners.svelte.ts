import { api, unwrap } from "#lib/api.ts";
import type { components } from "@horus/shared/client";
import { errorText } from "./nav.ts";

export type Runner = components["schemas"]["Runner"];
export type CreatedRunner = components["schemas"]["CreatedRunner"];

/** `Linux · 32 CPU · 128 GB · RTX 4090`, or a hint while a runner has never connected. */
export function runnerSpec(runner: Runner): string {
	const caps = runner.capabilities;
	if (!caps) return "Waiting for its first connection";
	const os = caps.os === "linux" ? "Linux" : caps.os === "darwin" ? "macOS" : caps.os;
	const parts = [os, `${caps.cpus} CPU`, `${Math.round(caps.memBytes / 2 ** 30)} GB`];
	if (caps.gpu.length) parts.push(caps.gpu[0]!.replace(/^NVIDIA\s+(GeForce\s+)?/i, ""));
	if (caps.driver === "process") parts.push("no isolation (test)");
	return parts.join(" · ");
}

/** The runners an organization can use: its own and the official ones. */
export class RunnersState {
	runners = $state<Runner[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	#timer: ReturnType<typeof setInterval> | null = null;

	constructor(private readonly orgId: () => string | undefined) {}

	get online(): Runner[] {
		return this.runners.filter((r) => r.online);
	}

	async load(): Promise<void> {
		const org = this.orgId();
		if (!org) return;
		try {
			this.runners = (await unwrap(api.GET("/v1/orgs/{org}/runners", { params: { path: { org } } }))).runners;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	/** Keeps online state fresh while a page is open. Returns the stop function. */
	watch(everyMs = 5000): () => void {
		void this.load();
		this.#timer = setInterval(() => void this.load(), everyMs);
		return () => {
			if (this.#timer) clearInterval(this.#timer);
			this.#timer = null;
		};
	}

	/** Registers a runner. The token in the result is shown once. */
	async register(name: string): Promise<CreatedRunner | null> {
		const org = this.orgId();
		if (!org) return null;
		this.error = null;
		try {
			const created = await unwrap(api.POST("/v1/orgs/{org}/runners", { params: { path: { org } }, body: { name } }));
			this.runners = [...this.runners, created.runner];
			return created;
		} catch (err) {
			this.error = errorText(err);
			return null;
		}
	}

	async remove(id: string): Promise<boolean> {
		const org = this.orgId();
		if (!org) return false;
		this.error = null;
		try {
			await unwrap(api.DELETE("/v1/orgs/{org}/runners/{id}", { params: { path: { org, id } } }));
			this.runners = this.runners.filter((r) => r.id !== id);
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		}
	}
}
