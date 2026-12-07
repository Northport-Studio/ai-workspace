/**
 * Frames: what a mod (or the AI in a chat) draws itself when the elements are not enough: a 3D viewer, a map, a page
 * of HTML. It runs in an iframe with `sandbox="allow-scripts"` and no `allow-same-origin`, so it has an opaque origin:
 * no cookies, no storage of Yard's, no access to the parent's DOM. Its document carries a CSP that allows only its
 * own inline code and the mod's files, and no network unless the mod lists hosts under `needs` (`network: host`).
 * It hears its data and answers with actions and its height through `postMessage`.
 */

/**
 * The page every frame loads: a shell of the web app's own (apps/web/static/view-frame.html). A `srcdoc` document would
 * inherit the app's content security policy, which blocks the inline code a frame runs; a page of its own has its own
 * policy. Sandboxed, the shell says `shell` to its parent, is sent the frame document (`frameShellMessage`) and writes
 * it over itself; it ignores messages from anyone but its parent and does nothing outside a sandbox.
 */
export const FRAME_SHELL = "/view-frame.html";

/** The sandbox of every frame. Never add `allow-same-origin`: with `allow-scripts` it undoes the sandbox. */
export const FRAME_SANDBOX = "allow-scripts";

/** A host a frame may reach: `api.example.com` or `*.example.com`, https only. Anything else is dropped. */
const HOST = /^(\*\.)?([a-z0-9-]+\.)+[a-z]{2,}$/i;

/**
 * The CSP of a frame's document: inline code and the mod's own files, nothing else (no forms, no frames). `network`
 * (the hosts the mod lists under `needs`) opens `connect-src` to those hosts over https; without it, no fetch at all.
 */
export function frameCsp(assetOrigin: string | null, network: readonly string[] = []): string {
	const own = assetOrigin ? ` ${assetOrigin}` : "";
	const hosts = network.filter((h) => HOST.test(h)).map((h) => `https://${h.toLowerCase()}`);
	const connect = hosts.length ? hosts.join(" ") : "'none'";
	return [`default-src 'none'`, `script-src 'unsafe-inline'${own}`, `style-src 'unsafe-inline'${own}`, `img-src data: blob:${own}`, `font-src data:${own}`, `connect-src ${connect}`, `form-action 'none'`, `base-uri 'none'`, `frame-src 'none'`].join("; ");
}

const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** The bridge every frame gets: `yard.on("data", f)`, `yard.call(action, with)`, `yard.resize(height)`. */
const BRIDGE = `<script>
(function(){var l={},last=null;window.yard={on:function(t,f){(l[t]=l[t]||[]).push(f);if(t==="data"&&last!==null)try{f(last)}catch(x){console.error(x)}},call:function(a,w){parent.postMessage({yard:1,type:"call",action:String(a),with:w||{}},"*")},resize:function(h){parent.postMessage({yard:1,type:"resize",height:Number(h)||0},"*")}};
addEventListener("message",function(e){if(e.source!==parent||!e.data||e.data.yard!==1)return;if(e.data.type==="data")last=e.data.payload;(l[e.data.type]||[]).forEach(function(f){try{f(e.data.payload)}catch(x){console.error(x)}})});
var fit=function(){parent.postMessage({yard:1,type:"resize",height:Math.ceil(document.documentElement.scrollHeight)},"*")};addEventListener("load",fit);if(window.ResizeObserver)new ResizeObserver(fit).observe(document.documentElement);parent.postMessage({yard:1,type:"ready"},"*");})();
</script>`;

/**
 * The document of a frame, written over the shell (`FRAME_SHELL`): the CSP, the bridge, and either the mod's script by URL or HTML written in the view. The
 * frame's code never shares a document with Yard; its height follows its content (it says so by message).
 */
export function frameDocument(input: { scriptUrl?: string; html?: string; assetOrigin: string | null; theme: "light" | "dark"; network?: readonly string[] }): string {
	const body = input.scriptUrl !== undefined ? `<script src="${escapeAttr(input.scriptUrl)}"></script>` : (input.html ?? "");
	return `<!doctype html><html data-theme="${input.theme}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${escapeAttr(frameCsp(input.assetOrigin, input.network))}"><meta name="color-scheme" content="${input.theme}"><style>html,body{margin:0;font:13px system-ui,sans-serif;background:transparent;color:CanvasText}</style>${BRIDGE}</head><body>${body}</body></html>`;
}

/** What the renderer sends the shell once it says `shell`: the frame's whole document. */
export function frameShellMessage(doc: string): { yard: 1; type: "document"; html: string } {
	return { yard: 1, type: "document", html: doc };
}

/** What a frame may say to the renderer. Anything else is ignored. */
export type FrameMessage = { type: "shell" } | { type: "call"; action: string; with: Record<string, unknown> } | { type: "resize"; height: number } | { type: "ready" };

/** Reads a message from a frame: only from that frame's window, only the shapes it may send. */
export function readFrameMessage(data: unknown): FrameMessage | null {
	if (!data || typeof data !== "object" || (data as { yard?: unknown }).yard !== 1) return null;
	const msg = data as { type?: unknown; action?: unknown; with?: unknown; height?: unknown };
	if (msg.type === "call" && typeof msg.action === "string" && msg.action.length <= 200) return { type: "call", action: msg.action, with: msg.with && typeof msg.with === "object" && !Array.isArray(msg.with) ? (msg.with as Record<string, unknown>) : {} };
	if (msg.type === "resize" && typeof msg.height === "number" && Number.isFinite(msg.height)) return { type: "resize", height: Math.max(40, Math.min(2000, Math.round(msg.height))) };
	if (msg.type === "ready") return { type: "ready" };
	if (msg.type === "shell") return { type: "shell" };
	return null;
}

/**
 * What the renderer sends a frame: its data as plain JSON (no functions, no prototypes, no cycles), or null when it
 * cannot be sent. Only the value the view names in `data` goes, never the whole scope.
 */
export function frameData(value: unknown): { yard: 1; type: "data"; payload: unknown } {
	let payload: unknown = null;
	try {
		payload = value === undefined ? null : JSON.parse(JSON.stringify(value));
	} catch {
		payload = null;
	}
	return { yard: 1, type: "data", payload };
}
