/**
 * How many of a workspace's own apps run right now: the number beside Apps in
 * the sidebar. Read once, and again whenever one of them changes state
 * (`app.status` on the workspace's channel, with no project).
 */
import { channels } from "@yard/shared/protocol";
import { hub } from "#lib/realtime/hub.ts";
import { appsApi } from "./client.ts";

const REFRESH_MS = 300;

export class RunningApps {
	count = $state(0);
	#timer: ReturnType<typeof setTimeout> | null = null;
	#seq = 0;

	/** Starts following a workspace; returns the function that stops it (what an `$effect` returns). */
	follow(workspaceId: string): () => void {
		const load = async () => {
			const seq = ++this.#seq;
			const answer = await appsApi.workspaceRunning(workspaceId).catch(() => null);
			if (answer && seq === this.#seq) this.count = answer.running;
		};
		const off = hub.subscribe(channels.workspace(workspaceId), (event) => {
			if (event.name !== "app.status" || (event.payload as { containerId?: string | null } | null)?.containerId) return;
			if (this.#timer) clearTimeout(this.#timer);
			this.#timer = setTimeout(() => void load(), REFRESH_MS);
		});
		void load();
		return () => {
			off();
			this.#seq++;
			if (this.#timer) clearTimeout(this.#timer);
			this.#timer = null;
			this.count = 0;
		};
	}
}
