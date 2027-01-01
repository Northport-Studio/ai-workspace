<script lang="ts">
	/**
	 * A view's `frame`: a sandboxed page (`sandbox="allow-scripts"`, never same-origin) with a CSP and no network unless
	 * the mod lists hosts. It loads the shell page (`FRAME_SHELL`), which is sent the frame's document by message; then
	 * it is sent `data` by message whenever that changes, sets its own height by message (unless it fills its place),
	 * and asks for actions, queries, watches and pages by message (the frame SDK, answered by `api`). A new document
	 * loads a new frame; a new theme is sent to the one there. Stateless: the height goes straight onto the element,
	 * and `data-frame-ready` once its document is up.
	 */
	import { untrack } from "svelte";
	import { FRAME_SANDBOX, FRAME_SHELL, frameChange, frameData, frameDocHeight, frameDocument, frameReply, frameShellMessage, frameSubmit, frameTheme, readFrameMessage, type FrameRect } from "../../src/view/index.ts";
	import type { FrameApi, FrameDocAt, FrameOverlay, ViewKv } from "./host.ts";

	interface Props {
		/** The mod's script, by URL, with the origin its files come from. */
		script?: { url: string; origin: string | null } | null;
		/** Or HTML: written in the view (or by the AI in a chat), or a mod's frame file inlined. */
		html?: string;
		/** What the frame is sent: plain JSON. */
		data?: unknown;
		/** Hosts it may reach over https (the mod's `network:` needs). */
		network?: readonly string[];
		theme?: "light" | "dark";
		title?: string;
		/** Its height until it says its own. */
		height?: number;
		/** Take the whole height of its place, and ignore the height the frame says. */
		fill?: boolean;
		/** The frame SDK as the host answers it. */
		api?: FrameApi;
		oncall?: (action: string, args: Record<string, unknown>) => void;
		/** Its mod's key–value cache (`yard.kv`), read and written as the person; without it, a frame's kv calls fail. */
		kv?: ViewKv;
		/**
		 * A message the page posted itself (`parent.postMessage`) that is not the frame SDK's: only from this frame's own
		 * window, in the sandbox's opaque origin. The data is the page's; the host checks its shape before it uses it.
		 */
		onpage?: (data: unknown) => void;
	}

	let { script = null, html, data, network = [], theme = "light", title = "Custom element", height = 240, fill = false, api, oncall, kv, onpage }: Props = $props();

	// The theme it starts with is in its document; a later one is sent by message, so the page keeps its state.
	const doc = $derived(frameDocument({ scriptUrl: script?.url, html: script ? undefined : (html ?? ""), assetOrigin: script?.origin ?? null, theme: untrack(() => theme), tokens: untrack(() => api?.tokens()), me: api?.me ?? null, network }));

	const errorOf = (err: unknown): string => (err as Error)?.message || String(err || "It failed.");

	function messages(el: HTMLIFrameElement, input: { doc: string; data: unknown; theme: "light" | "dark" }) {
		const { doc } = input;
		let current = input.data;
		let shownTheme = input.theme;
		// Opaque origin: the target can only be "*". The shell is sent its document once; data goes only after the
		// document's bridge says it is ready.
		let written = false;
		let ready = false;
		const watches = new Map<number, () => void>();
		// A compose sidebar waits for the frame's `onsubmit` (`submitted`, by id); it goes when the frame does.
		const submits = new Map<number, (error: string | null) => void>();
		const gone = new AbortController();
		// Doc editors drawn over the frame (`yard.doc`), by task: where the frame last said each element is.
		// …and reply boxes (`yard.reply`), under `reply:<project>`.
		const docs = new Map<string, { placed: FrameOverlay | null; rect: FrameRect | null; closed: boolean }>();
		/** Draws what `make` gives over the frame's element under `key`, in place of what was there; resolves when drawn. */
		const overlay = <T extends FrameOverlay>(key: string, rect: FrameRect, make: (at: FrameDocAt, onheight: (height: number) => void) => Promise<T>): Promise<T> => {
			closeDoc(key);
			const entry: { placed: FrameOverlay | null; rect: FrameRect | null; closed: boolean } = { placed: null, rect, closed: false };
			docs.set(key, entry);
			return make(docAt(rect), (height) => post(frameDocHeight(key, height))).then((placed) => {
				// The frame let go of it (or went) while it was being made: it goes at once.
				if (entry.closed) placed.close();
				else (entry.placed = placed), placed.place(entry.rect ? docAt(entry.rect) : null);
				return placed;
			});
		};
		const docAt = (rect: FrameRect): FrameDocAt => {
			const box = el.getBoundingClientRect();
			return { rect: { x: box.left + rect.x, y: box.top + rect.y, w: rect.w, h: rect.h }, clip: { x: box.left, y: box.top, w: box.width, h: box.height } };
		};
		const placeDocs = () => {
			for (const doc of docs.values()) doc.placed?.place(doc.rect ? docAt(doc.rect) : null);
		};
		const closeDoc = (task: string) => {
			const doc = docs.get(task);
			if (!doc) return;
			doc.closed = true;
			doc.placed?.close();
			docs.delete(task);
		};
		const submitTo = (id: number) => (values: Parameters<typeof frameSubmit>[1]) =>
			new Promise<string | null>((resolve) => {
				const timer = setTimeout(() => settle("The page did not answer. Try again."), 60_000);
				const settle = (error: string | null) => {
					clearTimeout(timer);
					submits.delete(id);
					resolve(error);
				};
				submits.set(id, settle);
				post(frameSubmit(id, values));
			});
		const post = (msg: unknown) => el.contentWindow?.postMessage(msg, "*");
		const send = () => {
			if (ready) post(frameData(current));
		};
		const sendTheme = (next: "light" | "dark") => {
			if (!ready || next === shownTheme) return;
			shownTheme = next;
			// The app's tokens change with the theme once its styles have; read them on the next frame.
			requestAnimationFrame(() => post(frameTheme(next, api?.tokens())));
		};
		const answer = (id: number, work: Promise<unknown>) => {
			// The frame waits for its answer by id; the window that asked gets it, nothing else.
			const target = el.contentWindow;
			work.then(
				(value) => target?.postMessage(frameReply(id, { ok: true, value }), "*"),
				(err: unknown) => target?.postMessage(frameReply(id, { ok: false, error: errorOf(err) }), "*"),
			);
		};
		const listen = (e: MessageEvent) => {
			if (e.source !== el.contentWindow) return;
			const msg = readFrameMessage(e.data);
			if (!msg) {
				if (e.origin === "null") onpage?.(e.data);
				return;
			}
			if (msg.type === "shell" && !written) {
				written = true;
				post(frameShellMessage(doc));
			} else if (msg.type === "resize") {
				if (!fill) el.style.height = `${msg.height}px`;
			} else if (msg.type === "ready") {
				ready = true;
				el.dataset.frameReady = "";
				send();
			} else if (msg.type === "call") {
				if (api && msg.id !== undefined) answer(msg.id, api.call(msg.action, msg.with));
				else {
					oncall?.(msg.action, msg.with);
					if (msg.id !== undefined) answer(msg.id, Promise.resolve(null));
				}
			} else if (msg.type === "query") answer(msg.id, api ? api.query(msg.kind, msg.opts) : Promise.reject(new Error("This frame cannot read data here.")));
			else if (msg.type === "watch") {
				if (api && !watches.has(msg.id)) watches.set(msg.id, api.watch(msg.kind, (change) => post(frameChange(msg.id, change))));
			} else if (msg.type === "unwatch") {
				watches.get(msg.id)?.();
				watches.delete(msg.id);
			} else if (msg.type === "open") api?.open(msg.href);
			else if (msg.type === "compose") {
				const compose = api?.compose;
				answer(msg.id, compose ? compose(msg.spec, submitTo(msg.id), gone.signal) : Promise.reject(new Error("This page cannot open a sidebar here.")));
			} else if (msg.type === "submitted") submits.get(msg.id)?.(msg.error);
			else if (msg.type === "project") answer(msg.id, api?.project ? api.project(msg.project) : Promise.reject(new Error("This frame cannot read projects here.")));
			else if (msg.type === "image") answer(msg.id, api?.image ? api.image(msg.project, msg.path) : Promise.reject(new Error("This frame cannot read projects here.")));
			else if (msg.type === "start") answer(msg.id, api?.start ? api.start(msg.draft) : Promise.reject(new Error("This page cannot start work here.")));
			else if (msg.type === "dropped") answer(msg.id, api?.dropped ? api.dropped(msg.drop) : Promise.reject(new Error("This page cannot read drops here.")));
			else if (msg.type === "pick") answer(msg.id, api?.pick ? api.pick(msg.opts) : Promise.reject(new Error("This page cannot pick here.")));
			else if (msg.type === "attach") answer(msg.id, api?.attachFile ? api.attachFile(msg.file, msg.name) : Promise.reject(new Error("This page cannot take files here.")));
			else if (msg.type === "doc") {
				if (!api?.doc) answer(msg.id, Promise.reject(new Error("This page cannot show docs here.")));
				else {
					const doc = api.doc;
					const task = msg.task;
					answer(msg.id, overlay(task, msg.rect, (at, onheight) => doc(task, at, onheight)).then((placed) => ({ docId: placed.docId })));
				}
			} else if (msg.type === "replybox") {
				if (!api?.reply) answer(msg.id, Promise.reject(new Error("This page cannot answer projects here.")));
				else {
					const reply = api.reply;
					const { project, opts } = msg;
					answer(msg.id, overlay(msg.key, msg.rect, (at, onheight) => reply(project, opts, at, onheight)).then(() => ({})));
				}
			} else if (msg.type === "docrect") {
				const doc = docs.get(msg.task);
				if (!doc) return;
				if (!msg.rect) closeDoc(msg.task);
				else (doc.rect = msg.rect), doc.placed?.place(docAt(msg.rect));
			} else if (msg.type === "kv") {
				if (!kv) answer(msg.id, Promise.reject(new Error("This frame has no key–value cache here.")));
				else answer(msg.id, msg.op === "get" ? kv.get(msg.key, msg.scope) : kv.set(msg.key, msg.value, msg.scope).then(() => msg.value));
			}
		};
		addEventListener("message", listen);
		// The frame itself moves when the app's page scrolls or resizes: its doc editors move with it.
		addEventListener("scroll", placeDocs, true);
		addEventListener("resize", placeDocs);
		return {
			update(next: { doc: string; data: unknown; theme: "light" | "dark" }) {
				current = next.data;
				send();
				sendTheme(next.theme);
			},
			destroy: () => {
				removeEventListener("message", listen);
				removeEventListener("scroll", placeDocs, true);
				removeEventListener("resize", placeDocs);
				for (const task of [...docs.keys()]) closeDoc(task);
				for (const stop of watches.values()) stop();
				watches.clear();
				for (const settle of submits.values()) settle("The page closed.");
				gone.abort();
			},
		};
	}
</script>

{#key doc}
	<iframe class={["block w-full rounded-(--r-3) border border-line", fill && "min-h-0 flex-1"]} {title} sandbox={FRAME_SANDBOX} referrerpolicy="no-referrer" src={FRAME_SHELL} style={fill ? "height:100%" : `height:${height}px`} use:messages={{ doc, data, theme }} data-view-frame></iframe>
{/key}
