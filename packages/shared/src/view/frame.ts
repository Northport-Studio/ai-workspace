/**
 * Custom elements: what a mod draws itself (a 3D viewer, a map) when the elements are not enough. It runs in an
 * iframe with `sandbox="allow-scripts"` and no `allow-same-origin`, so it has an opaque origin: no cookies, no
 * storage of Yard's, no access to the parent's DOM. Its document carries a CSP that allows only its own inline
 * code and the mod's files, and no network. It hears its data and answers with actions through `postMessage`.
 */

/** The sandbox of every custom element. Never add `allow-same-origin`: with `allow-scripts` it undoes the sandbox. */
export const FRAME_SANDBOX = "allow-scripts";

/** The CSP of a custom element's document: inline code and the mod's own files, nothing else (no fetch, no forms). */
export function frameCsp(assetOrigin: string | null): string {
	const own = assetOrigin ? ` ${assetOrigin}` : "";
	return [`default-src 'none'`, `script-src 'unsafe-inline'${own}`, `style-src 'unsafe-inline'${own}`, `img-src data: blob:${own}`, `font-src data:${own}`, `connect-src 'none'`, `form-action 'none'`, `base-uri 'none'`, `frame-src 'none'`].join("; ");
}

const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * The `srcdoc` of a custom element: the CSP, a tiny bridge (`yard.on("data", …)`, `yard.call(action, with)`), and
 * the mod's script by URL. The mod's code never shares a document with Yard.
 */
export function frameDocument(input: { scriptUrl: string; assetOrigin: string | null; theme: "light" | "dark" }): string {
	return `<!doctype html><html data-theme="${input.theme}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${escapeAttr(frameCsp(input.assetOrigin))}"><style>html,body{margin:0;font:13px system-ui,sans-serif;background:transparent;color:${input.theme === "dark" ? "#e6e6e6" : "#1a1a1a"}}</style></head><body><script>
(function(){var l={};window.yard={on:function(t,f){(l[t]=l[t]||[]).push(f)},call:function(a,w){parent.postMessage({yard:1,type:"call",action:String(a),with:w||{}},"*")},resize:function(h){parent.postMessage({yard:1,type:"resize",height:Number(h)||0},"*")}};
addEventListener("message",function(e){if(e.source!==parent||!e.data||e.data.yard!==1)return;(l[e.data.type]||[]).forEach(function(f){try{f(e.data.payload)}catch(x){console.error(x)}})});})();
</script><script src="${escapeAttr(input.scriptUrl)}"></script></body></html>`;
}

/** What a frame may say to the renderer. Anything else is ignored. */
export type FrameMessage = { type: "call"; action: string; with: Record<string, unknown> } | { type: "resize"; height: number };

/** Reads a message from a frame: only from that frame's window, only the two shapes it may send. */
export function readFrameMessage(data: unknown): FrameMessage | null {
	if (!data || typeof data !== "object" || (data as { yard?: unknown }).yard !== 1) return null;
	const msg = data as { type?: unknown; action?: unknown; with?: unknown; height?: unknown };
	if (msg.type === "call" && typeof msg.action === "string" && msg.action.length <= 200) return { type: "call", action: msg.action, with: msg.with && typeof msg.with === "object" && !Array.isArray(msg.with) ? (msg.with as Record<string, unknown>) : {} };
	if (msg.type === "resize" && typeof msg.height === "number" && Number.isFinite(msg.height)) return { type: "resize", height: Math.max(40, Math.min(2000, Math.round(msg.height))) };
	return null;
}
