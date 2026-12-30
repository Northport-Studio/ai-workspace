import type { HubEvent } from "@yard/shared/realtime";
import { type DocWhere, liveDocIds, ydocPage } from "@yard/shared/doc";
import { DocProvider } from "@yard/shared/realtime";
import * as Y from "yjs";
import { hub } from "./hub.ts";

/** While the socket is down, data that follows events is read this often instead; never while it is up. */
export const FALLBACK_POLL_MS = 60_000;

/**
 * Runs `load` at most once per `gapMs`: the first call after a quiet spell goes after `delayMs`, later ones wait for
 * the gap to pass, and calls in between fold into that one. Returns the trigger and the stop function.
 */
export function coalesce(load: () => void, delayMs = 250, gapMs = 0): { soon: () => void; stop: () => void } {
	let timer: ReturnType<typeof setTimeout> | null = null;
	let last = 0;
	return {
		soon() {
			if (timer) return;
			const wait = Math.max(delayMs, last + gapMs - Date.now());
			timer = setTimeout(() => {
				timer = null;
				last = Date.now();
				load();
			}, wait);
		},
		stop() {
			if (timer) clearTimeout(timer);
			timer = null;
		},
	};
}

export interface LiveOptions {
	/** Hub channels whose events say the data changed. */
	channels: string[];
	/** Whether the event means the data must be read again (one it can patch in place is handled here and answers false). */
	matches: (event: HubEvent) => boolean;
	load: () => void;
	/** Events in a row within this make one reading. */
	delayMs?: number;
	/** No two readings closer than this. */
	gapMs?: number;
}

/**
 * Keeps data fresh from socket events instead of a timer: read now, read again when a matching event comes and once
 * after every reconnect (events sent while it was down were not heard), and every minute only while the socket is
 * down. Returns the stop function.
 */
export function live(options: LiveOptions): () => void {
	// A socket still connecting acks late: what changed between the first reading and that ack is read again then.
	const wasOpen = hub.status === "open";
	hub.start();
	const reload = coalesce(options.load, options.delayMs, options.gapMs);
	options.load();
	const offs = options.channels.map((channel) => {
		let first = true;
		return hub.subscribe(channel, (event) => options.matches(event) && reload.soon(), {
			// Every (re)subscription but the first on an open socket: the reading above covers that one.
			onReady: () => {
				if (!first || !wasOpen) reload.soon();
				first = false;
			},
		});
	});
	const fallback = setInterval(() => {
		if (hub.status !== "open") options.load();
	}, FALLBACK_POLL_MS);
	return () => {
		for (const off of offs) off();
		clearInterval(fallback);
		reload.stop();
	};
}

/** A live doc or canvas (plan A26, A48): its own Yjs document on its own channel, `doc:ydoc:<ws>:<doc>` or `doc:ycanvas:<ws>:<bundle>`. */
export interface LiveDocument {
	doc: Y.Doc;
	provider: DocProvider;
	/** A doc's page (`page:<doc>`); null for a canvas. */
	page: Y.XmlFragment | null;
	/** Tells the others in the doc which section this tab is in (null: none, or the intro). */
	setWhere(section: string | null): void;
	/** Leaves the channel and frees the document. */
	destroy(): void;
}

function open(docId: string, page: (doc: Y.Doc) => Y.XmlFragment | null, liveId: string): LiveDocument {
	hub.start();
	const doc = new Y.Doc();
	const provider = new DocProvider(hub, docId, doc);
	return {
		doc,
		provider,
		page: page(doc),
		setWhere(section) {
			const where: DocWhere = { doc: liveId, section };
			provider.awareness.setLocalStateField("where", where);
		},
		destroy() {
			provider.destroy();
			doc.destroy();
		},
	};
}

/** Opens one doc's live document (the runner moves the workspace's docs to live ones on the way; it refuses, `not_migrated`, after a rollback). */
export function liveDoc(workspaceId: string, docId: string): LiveDocument {
	return open(liveDocIds.doc(workspaceId, docId), (doc) => ydocPage(doc, docId), docId);
}

/** Opens a `.ycanvas` bundle's live document (not the workspace's main canvas, which is `ws:<id>`). */
export function liveCanvas(workspaceId: string, bundle: string): LiveDocument {
	return open(liveDocIds.canvas(workspaceId, bundle), () => null, bundle);
}
