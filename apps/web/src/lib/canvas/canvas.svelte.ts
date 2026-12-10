import { untrack } from "svelte";
import { CommentsState } from "#lib/comments/comments.svelte.ts";
import { needsMembers } from "./ownership.ts";
import type { CanvasHost } from "./host.ts";
import { MirrorSources } from "./mirrors.svelte.ts";
import { MonitorBlocks } from "./monitor-blocks.svelte.ts";
import { SpecBlocks } from "./spec-blocks.svelte.ts";
import { BlockChats } from "./block-chats.svelte.ts";
import { StatBlocks } from "./stat-blocks.svelte.ts";
import { PrototypeBlocks } from "./prototype-blocks.svelte.ts";
import { saveViewport } from "./viewport-memory.ts";
import { loadOwnersChoice, RETRY_MS, STALL_MAX_MS, STALL_MS, VIEW_SAVE_MS } from "./canvas-shared.ts";
import { CanvasMoves } from "./canvas-moves.svelte.ts";

export { displayUrl, fileKind, normalizeUrl } from "./canvas-shared.ts";

/**
 * One canvas: its collaborative document, what is selected, where the
 * viewport is, and every action a person can take. Created per canvas view
 * with the host it lives in; call `destroy()` when the view goes away.
 */
export class CanvasState extends CanvasMoves {
	readonly #stopEffects: () => void;

	/** Ends what `host.attach` started. */
	#detach: (() => void) | null = null;

	/** Comment threads on this canvas's blocks. */
	readonly comments: CommentsState;
	#stopComments: () => void;
	/** The documents the mirrors on this canvas show blocks of. */
	readonly mirrors: MirrorSources;
	/** The flow, cron, insight and environment blocks: adding them, what they show, their connectors. */
	readonly monitors: MonitorBlocks = new MonitorBlocks(this);
	/** The spec blocks: adding them, the blocks they are about, the panel one opens in, the project one mirrors. */
	readonly specs: SpecBlocks;
	/** The chats of blocks an agent works on (stats, prototypes): whether it works, what it is doing, its log. */
	readonly blockChats: BlockChats;
	/** The stat blocks: their queries and answers, the form that adds one, what their menu does. */
	readonly stats: StatBlocks;
	/** The prototypes of this canvas: their galleries, the review, comments, and their screens as chat context. */
	readonly prototypes: PrototypeBlocks;

	constructor(host: CanvasHost) {
		super(host);
		this.mirrors = new MirrorSources(host.socket, () => host.sheets);
		this.specs = new SpecBlocks(this);
		this.blockChats = new BlockChats(this);
		this.stats = new StatBlocks(this);
		this.prototypes = new PrototypeBlocks(this);
		this.comments = new CommentsState(host.workspaceId, host.container, { toast: (text) => host.toast(text), sheetId: () => this.blockChats.sheetId });
		this.#stopComments = this.comments.start();
		this.#detach = host.attach?.(this) ?? null;
		this.ownersChoice = loadOwnersChoice(host.user.id);
		this.#stopEffects = $effect.root(() => {
			this.wasOffline = host.runnerOffline === true;
			// Blocks from before `byId` was kept go by a first name: the members tell whose it is.
			$effect(() => {
				if (this.members || !host.loadMembers || !needsMembers(this.topLevel)) return;
				untrack(() => {
					this.members = [];
					host.loadMembers?.().then(
						(members) => (this.members = members),
						() => {},
					);
				});
			});
			$effect(() => {
				const snapshot = host.snapshot;
				const docId = host.docId;
				void this.attempt;
				untrack(() => this.open(snapshot, docId));
			});
			// The runner went away or came back. Nothing on screen is thrown away: the document and whatever was typed
			// into it just before stay (the server keeps edits that arrive while the runner is away and applies them when
			// it is back). The canvas is read-only meanwhile; when the runner is back, everything this tab has is offered
			// to the server again, in case some of it did not get through.
			$effect(() => {
				const offline = host.runnerOffline === true;
				untrack(() => {
					if (offline === this.wasOffline) return;
					this.wasOffline = offline;
					if (offline && (this.drag || this.resizing)) this.refused();
					if (!offline && this.shown && !this.shown.snapshot) this.shown.provider?.resync();
				});
			});
			// The moment the canvas is read-only, whatever was in progress stops: a drag or a resize would not be saved.
			$effect(() => {
				const readOnly = this.readOnly;
				untrack(() => {
					if (readOnly) this.halt();
				});
			});
			// Each sheet a mirror here comes from is followed while the mirror is here.
			$effect(() => {
				const own = host.docId;
				const wanted = new Set(this.allBlocks.flatMap((block) => (block.type === "mirror" && block.source.doc !== own ? [block.source.doc] : [])));
				// The library this canvas gathers into is followed from the start: what is added here is made there.
				const library = host.gathersInto?.(host.docId) ?? null;
				if (library && library !== own) wanted.add(library);
				void host.sheets;
				untrack(() => this.mirrors.follow(wanted));
			});
			// "Show hidden": mirrors turned off on this sheet come and go.
			$effect(() => {
				void host.showHidden;
				untrack(() => {
					this.blocksDirty = true;
					this.flush();
				});
			});
			// The view is remembered a moment after the person stops moving around, once it has been placed.
			$effect(() => {
				const viewport = this.viewport;
				const size = this.size;
				const docId = untrack(() => this.placed);
				if (!docId) return;
				const timer = setTimeout(() => saveViewport(docId, viewport, size), VIEW_SAVE_MS);
				return () => clearTimeout(timer);
			});
			// A document that does not open is tried again.
			$effect(() => {
				if (host.snapshot) return;
				const state = this.sync;
				void this.attempt;
				if (this.refreshing) return;
				if (state === "synced") {
					this.stalls = 0;
					return;
				}
				let wait = RETRY_MS;
				if (state === "unavailable") {
					// The runner was offline, or the document did not load. Worth another go once the runner is reachable again.
					const code = untrack(() => this.provider?.errorCode);
					if (this.offline || code === "forbidden" || code === "too_many") return;
				} else {
					// Still waiting for the first sync. The server can miss the opening message while it fetches
					// the document from the runner, and then never answers it; opening again gets through.
					wait = Math.min(STALL_MAX_MS, STALL_MS * 2 ** this.stalls);
				}
				const timer = setTimeout(() => {
					if (state === "connecting" && host.socket.status === "open") this.stalls++;
					this.attempt++;
				}, wait);
				return () => clearTimeout(timer);
			});
		});
	}

	destroy(): void {
		if (this.placed) saveViewport(this.placed, this.viewport, this.size);
		this.mirrors.destroy();
		this.specs.destroy();
		this.stats.destroy();
		this.blockChats.destroy();
		this.#stopComments();
		this.#detach?.();
		this.#detach = null;
		if (this.presenceTimer) clearTimeout(this.presenceTimer);
		this.presenceTimer = null;
		this.#stopEffects();
		this.close();
	}
}

/**
 * A canvas state that outlives the page that opens it (`holdCanvas`). Made under that page, its deriveds would stop
 * following once the page is gone: the next page to take it over would show the document as it was.
 */
export function detachedCanvas(host: CanvasHost): CanvasState {
	let state!: CanvasState;
	const stop = $effect.root(() => {
		state = new CanvasState(host);
	});
	const destroy = state.destroy.bind(state);
	state.destroy = () => {
		destroy();
		stop();
	};
	return state;
}
