/**
 * A mod's webhooks (plan 04), the system behind `ModWebhooks.svelte`: its addresses, the kept calls of the one opened,
 * a replay, a removal, and a new secret (made, or the service's pasted) shown this once. The page makes it and loads
 * it, and loads it again when the setup section makes a webhook.
 */
import type { ModWebhookDto, ModWebhookEvent } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

export class ModWebhooksState {
	hooks = $state.raw<ModWebhookDto[]>([]);
	events = $state.raw<Record<string, ModWebhookEvent[]>>({});
	/** The webhook whose calls are shown. */
	open = $state<string | null>(null);
	busy = $state<string | null>(null);
	/** The service's own secret, pasted for the webhook being given a new one. */
	pasted = $state("");
	/** The webhook being given a new secret. */
	rotating = $state<string | null>(null);
	secret = $state<{ id: string; value: string } | null>(null);
	readonly workspaceId: string;
	readonly modId: string;

	constructor(workspaceId: string, modId: string) {
		this.workspaceId = workspaceId;
		this.modId = modId;
	}

	get #path() {
		return { ws: this.workspaceId, mod: this.modId };
	}

	async load(): Promise<void> {
		this.hooks = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}/webhooks", { params: { path: this.#path } }))
			.then((r) => r.webhooks)
			.catch(() => []);
		if (this.open) await this.loadEvents(this.open);
	}

	async loadEvents(hook: string): Promise<void> {
		const list = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}/webhooks/{hook}/events", { params: { path: { ...this.#path, hook } } })).catch(() => ({ events: [] }));
		this.events = { ...this.events, [hook]: list.events };
	}

	async #act(key: string, run: () => Promise<unknown>, done: string): Promise<boolean> {
		this.busy = key;
		try {
			await run();
			toasts.show(done);
			await this.load();
			return true;
		} catch (err) {
			toasts.show((err as Error).message || "That did not work.", "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	/** Shows or hides a webhook's calls. */
	toggle(hook: string): void {
		this.open = this.open === hook ? null : hook;
		if (this.open) void this.loadEvents(this.open);
	}

	/** Opens or closes the new secret box of a webhook. */
	toggleRotate(hook: string): void {
		this.rotating = this.rotating === hook ? null : hook;
	}

	replay(hook: string, event: string): Promise<boolean> {
		return this.#act(`replay:${event}`, () => unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/webhooks/{hook}/events/{event}/replay", { params: { path: { ...this.#path, hook, event } } })), "Replayed through the system.");
	}

	remove(hook: string): Promise<boolean> {
		return this.#act(`remove:${hook}`, () => unwrap(api.DELETE("/v1/workspaces/{ws}/mods/{mod}/webhooks/{hook}", { params: { path: { ...this.#path, hook } } })), "The webhook is removed. The service's calls to it now get 404.");
	}

	async rotate(hook: string): Promise<void> {
		this.busy = `rotate:${hook}`;
		const pasted = this.pasted.trim();
		try {
			const made = await unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/webhooks/{hook}/rotate", { params: { path: { ...this.#path, hook } }, body: pasted ? { secret: pasted } : {} }));
			this.secret = made.secret ? { id: hook, value: made.secret } : null;
			toasts.show(pasted ? "The service's secret is saved." : "A new secret: paste it into the service.");
			this.pasted = "";
			this.rotating = null;
			await this.load();
		} catch (err) {
			toasts.show((err as Error).message || "That did not work.", "error");
		} finally {
			this.busy = null;
		}
	}
}
