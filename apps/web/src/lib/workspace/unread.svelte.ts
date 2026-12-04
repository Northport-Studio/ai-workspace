import type { SubscriptionDto, UnreadItemDto } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";

/** Workspace events after which what is new for the person may have changed: a task or cycle, a mention, a comment. */
const NEWS = new Set(["unread.changed", "plan.changed", "link.changed", "comment.thread"]);

/** The kinds a person follows; conversations keep their own read state (`MessagesState`). */
export const followable = (key: string): boolean => /^(doc|task|cycle|project):/.test(key);

/**
 * What the signed-in person follows in a workspace (docs, tasks and cycles they made, were mentioned in or subscribed
 * to; their projects) and whether something is new in each: the sidebar's and the tabs' unread dots and `@` counts.
 * Kept live from the person's own channel and the workspace's; opening a thing marks it read (`seen`).
 */
export class UnreadState {
	items = $state.raw<UnreadItemDto[]>([]);
	loaded = $state(false);
	readonly byKey = $derived(new Map(this.items.map((item) => [item.key, item])));
	#off: (() => void)[] = [];
	#users = 0;
	#timer: ReturnType<typeof setTimeout> | null = null;
	/** Keys on screen now: news on one of them is read at once. */
	#open = new Map<string, number>();

	constructor(
		readonly workspaceId: string,
		readonly userId: string,
	) {}

	/** Starts listening (once, however many views use it); the returned function lets go. */
	start(): () => void {
		if (this.#users++ === 0) {
			hub.start();
			const on = (event: { name: string }) => NEWS.has(event.name) && this.#soon();
			this.#off = [hub.subscribe(`user:${this.userId}`, on, { onReady: () => void this.load() }), hub.subscribe(`ws:${this.workspaceId}`, on)];
		}
		let stopped = false;
		return () => {
			if (stopped) return;
			stopped = true;
			if (--this.#users === 0) {
				this.#off.splice(0).forEach((off) => off());
				if (this.#timer) clearTimeout(this.#timer);
			}
		};
	}

	#soon(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = setTimeout(() => {
			this.#timer = null;
			void this.load();
		}, 300);
	}

	async load(): Promise<void> {
		try {
			const { items } = await unwrap(api.GET("/v1/workspaces/{ws}/unread", { params: { path: { ws: this.workspaceId } } }));
			this.items = items;
			this.loaded = true;
			// What is open stays read: news on it while it is on screen is seen at once.
			for (const key of this.#open.keys()) if (this.byKey.get(key)?.unread) void this.seen(key);
		} catch {
			// Keep what was shown; the next event loads again.
		}
	}

	/** How a sidebar row or a tab shows `key`: unread (bold, a dot), read (muted), or not followed (undefined). */
	state(key: string | null | undefined): { unread: boolean; mentions: number } | undefined {
		const item = key ? this.byKey.get(key) : undefined;
		return item && { unread: item.unread, mentions: item.mentions };
	}

	/** Marks `key` read for this person only. */
	async seen(key: string): Promise<void> {
		if (!followable(key)) return;
		const item = this.byKey.get(key);
		if (item && !item.unread && !item.mentions) return;
		if (item) this.items = this.items.map((each) => (each.key === key ? { ...each, unread: false, mentions: 0 } : each));
		await api.POST("/v1/workspaces/{ws}/subscriptions/{key}/seen", { params: { path: { ws: this.workspaceId, key } } });
	}

	/** While a view shows `key` it stays read; the returned function is for when it closes. */
	open(key: string): () => void {
		if (!followable(key)) return () => {};
		this.#open.set(key, (this.#open.get(key) ?? 0) + 1);
		void this.seen(key);
		return () => {
			const left = (this.#open.get(key) ?? 1) - 1;
			if (left > 0) this.#open.set(key, left);
			else this.#open.delete(key);
		};
	}

	async subscription(key: string): Promise<SubscriptionDto> {
		return unwrap(api.GET("/v1/workspaces/{ws}/subscriptions/{key}", { params: { path: { ws: this.workspaceId, key } } }));
	}

	/** Subscribe (`on`) or Unsubscribe from `key`, for its Linked panel. */
	async setSubscribed(key: string, on: boolean): Promise<SubscriptionDto> {
		const params = { params: { path: { ws: this.workspaceId, key } } };
		const result = await unwrap(on ? api.PUT("/v1/workspaces/{ws}/subscriptions/{key}", params) : api.DELETE("/v1/workspaces/{ws}/subscriptions/{key}", params));
		await this.load();
		return result;
	}
}

const shared = new Map<string, UnreadState>();
/** One state per workspace and person, so the sidebar, the tabs and the Linked panel agree. */
export function unreadFor(workspaceId: string, userId: string): UnreadState {
	const key = `${workspaceId}:${userId}`;
	let state = shared.get(key);
	if (!state) shared.set(key, (state = new UnreadState(workspaceId, userId)));
	return state;
}
