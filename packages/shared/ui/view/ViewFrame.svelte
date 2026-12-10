<script lang="ts">
	/**
	 * A view's `frame`: a sandboxed page (`sandbox="allow-scripts"`, never same-origin) with a CSP and no network unless
	 * the mod lists hosts. It loads the shell page (`FRAME_SHELL`), which is sent the frame's document by message; then
	 * it is sent `data` by message whenever that changes, sets its own height by message, and asks for actions by
	 * message (`oncall`). A new document loads a new frame. Stateless: the height goes straight onto the element, and
	 * `data-frame-ready` once its document is up.
	 */
	import { FRAME_SANDBOX, FRAME_SHELL, frameData, frameDocument, frameReply, frameShellMessage, readFrameMessage } from "../../src/view/index.ts";
	import type { ViewKv } from "./host.ts";

	interface Props {
		/** The mod's script, by URL, with the origin its files come from. */
		script?: { url: string; origin: string | null } | null;
		/** Or HTML written in the view (or by the AI in a chat). */
		html?: string;
		/** What the frame is sent: plain JSON. */
		data?: unknown;
		/** Hosts it may reach over https (the mod's `network:` needs). */
		network?: readonly string[];
		theme?: "light" | "dark";
		title?: string;
		/** Its height until it says its own. */
		height?: number;
		oncall?: (action: string, args: Record<string, unknown>) => void;
		/** Its mod's key–value cache (`yard.kv`), read and written as the person; without it, a frame's kv calls fail. */
		kv?: ViewKv;
	}

	let { script = null, html, data, network = [], theme = "light", title = "Custom element", height = 240, oncall, kv }: Props = $props();

	const doc = $derived(frameDocument({ scriptUrl: script?.url, html: script ? undefined : (html ?? ""), assetOrigin: script?.origin ?? null, theme, network }));

	function messages(el: HTMLIFrameElement, input: { doc: string; data: unknown }) {
		const { doc } = input;
		let current = input.data;
		// Opaque origin: the target can only be "*". The shell is sent its document once; data goes only after the
		// document's bridge says it is ready.
		let written = false;
		let ready = false;
		const send = () => {
			if (ready) el.contentWindow?.postMessage(frameData(current), "*");
		};
		const listen = (e: MessageEvent) => {
			if (e.source !== el.contentWindow) return;
			const msg = readFrameMessage(e.data);
			if (msg?.type === "shell" && !written) {
				written = true;
				el.contentWindow?.postMessage(frameShellMessage(doc), "*");
			} else if (msg?.type === "resize") el.style.height = `${msg.height}px`;
			else if (msg?.type === "ready") {
				ready = true;
				el.dataset.frameReady = "";
				send();
			} else if (msg?.type === "call") oncall?.(msg.action, msg.with);
			else if (msg?.type === "kv") {
				// The frame waits for its answer by id; the window that asked gets it, nothing else.
				const target = el.contentWindow;
				const answer = (reply: ReturnType<typeof frameReply>) => target?.postMessage(reply, "*");
				if (!kv) answer(frameReply(msg.id, { ok: false, error: "This frame has no key–value cache here." }));
				else
					(msg.op === "get" ? kv.get(msg.key, msg.scope) : kv.set(msg.key, msg.value, msg.scope).then(() => msg.value)).then(
						(value) => answer(frameReply(msg.id, { ok: true, value })),
						(err: unknown) => answer(frameReply(msg.id, { ok: false, error: (err as Error)?.message || "It could not be kept." })),
					);
			}
		};
		addEventListener("message", listen);
		return {
			update(next: { doc: string; data: unknown }) {
				current = next.data;
				send();
			},
			destroy: () => removeEventListener("message", listen),
		};
	}
</script>

{#key doc}
	<iframe class="block w-full rounded-panel border border-line" {title} sandbox={FRAME_SANDBOX} referrerpolicy="no-referrer" src={FRAME_SHELL} style={`height:${height}px`} use:messages={{ doc, data }} data-view-frame></iframe>
{/key}
