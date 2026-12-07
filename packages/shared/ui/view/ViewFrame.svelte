<script lang="ts">
	/**
	 * A view's `frame`: a sandboxed page (`sandbox="allow-scripts"`, never same-origin) with a CSP and no network unless
	 * the mod lists hosts. It is sent `data` by message whenever that changes, sets its own height by message, and asks
	 * for actions by message (`oncall`). Stateless: the height goes straight onto the element.
	 */
	import { FRAME_SANDBOX, frameData, frameDocument, readFrameMessage } from "../../src/view/index.ts";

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
	}

	let { script = null, html, data, network = [], theme = "light", title = "Custom element", height = 240, oncall }: Props = $props();

	const doc = $derived(frameDocument({ scriptUrl: script?.url, html: script ? undefined : (html ?? ""), assetOrigin: script?.origin ?? null, theme, network }));

	function messages(el: HTMLIFrameElement, payload: unknown) {
		let current = payload;
		const send = () => el.contentWindow?.postMessage(frameData(current), "*");
		const listen = (e: MessageEvent) => {
			if (e.source !== el.contentWindow) return;
			const msg = readFrameMessage(e.data);
			if (msg?.type === "resize") el.style.height = `${msg.height}px`;
			else if (msg?.type === "ready") send();
			else if (msg?.type === "call") oncall?.(msg.action, msg.with);
		};
		addEventListener("message", listen);
		el.addEventListener("load", send);
		return {
			update(next: unknown) {
				current = next;
				send();
			},
			destroy: () => {
				removeEventListener("message", listen);
				el.removeEventListener("load", send);
			},
		};
	}
</script>

<iframe class="block w-full rounded-panel border border-line" {title} sandbox={FRAME_SANDBOX} referrerpolicy="no-referrer" srcdoc={doc} style={`height:${height}px`} use:messages={data} data-view-frame></iframe>
