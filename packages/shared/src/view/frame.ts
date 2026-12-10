/**
 * Frames: what a mod (or the AI in a chat) draws itself when the elements are not enough: a 3D viewer, a map, a page
 * of HTML. It runs in an iframe with `sandbox="allow-scripts"` and no `allow-same-origin`, so it has an opaque origin:
 * no cookies, no storage of Yard's, no access to the parent's DOM. Its document carries a CSP that allows only its
 * own inline code and the mod's files, and no network unless the mod lists hosts under `needs` (`network: host`).
 * It hears its data and answers with actions and its height through `postMessage`, and keeps values in its mod's
 * key–value cache (`yard.kv`) the same way: the renderer reads and writes them for it, as the person, under the mod.
 */
import { escapeHtml as escapeAttr } from "../html.ts";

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

/**
 * The bridge every frame gets: `yard.on("data", f)`, `yard.call(action, with)`, `yard.resize(height)`, and
 * `yard.kv.get(key, scope)` / `yard.kv.set(key, value, scope)`, which answer with a promise (scope `member` unless
 * named: `project`, `org`).
 */
const BRIDGE = `<script>
(function(){var l={},last=null,n=0,w={};var kv=function(op,k,v,s){return new Promise(function(ok,no){var id=++n;w[id]={ok:ok,no:no};parent.postMessage({yard:1,type:"kv",id:id,op:op,key:String(k),value:v===undefined?null:v,scope:s||"member"},"*")})};
window.yard={on:function(t,f){(l[t]=l[t]||[]).push(f);if(t==="data"&&last!==null)try{f(last)}catch(x){console.error(x)}},call:function(a,w){parent.postMessage({yard:1,type:"call",action:String(a),with:w||{}},"*")},resize:function(h){parent.postMessage({yard:1,type:"resize",height:Number(h)||0},"*")},kv:{get:function(k,s){return kv("get",k,null,s)},set:function(k,v,s){return kv("set",k,v,s)}}};
addEventListener("message",function(e){if(e.source!==parent||!e.data||e.data.yard!==1)return;if(e.data.type==="reply"){var p=w[e.data.id];if(p){delete w[e.data.id];e.data.ok?p.ok(e.data.value):p.no(new Error(String(e.data.error||"failed")))}return}if(e.data.type==="data")last=e.data.payload;(l[e.data.type]||[]).forEach(function(f){try{f(e.data.payload)}catch(x){console.error(x)}})});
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
export type FrameMessage =
	| { type: "shell" }
	| { type: "call"; action: string; with: Record<string, unknown> }
	| { type: "resize"; height: number }
	| { type: "ready" }
	| { type: "kv"; id: number; op: "get" | "set"; key: string; scope: FrameKvScope; value: unknown };

/** Whose value a frame reads or writes: the person's own, the project's or the org's (the API checks who may write). */
export type FrameKvScope = "member" | "project" | "org";
const KV_SCOPES: readonly FrameKvScope[] = ["member", "project", "org"];

/** A frame keeps at most this much in one value (it goes as JSON). */
export const FRAME_KV_MAX = 64_000;

/** Reads a message from a frame: only from that frame's window, only the shapes it may send. */
export function readFrameMessage(data: unknown): FrameMessage | null {
	if (!data || typeof data !== "object" || (data as { yard?: unknown }).yard !== 1) return null;
	const msg = data as { type?: unknown; action?: unknown; with?: unknown; height?: unknown };
	if (msg.type === "call" && typeof msg.action === "string" && msg.action.length <= 200) return { type: "call", action: msg.action, with: msg.with && typeof msg.with === "object" && !Array.isArray(msg.with) ? (msg.with as Record<string, unknown>) : {} };
	if (msg.type === "resize" && typeof msg.height === "number" && Number.isFinite(msg.height)) return { type: "resize", height: Math.max(40, Math.min(2000, Math.round(msg.height))) };
	if (msg.type === "ready") return { type: "ready" };
	if (msg.type === "kv") {
		const kv = data as { id?: unknown; op?: unknown; key?: unknown; scope?: unknown; value?: unknown };
		if (typeof kv.id !== "number" || !Number.isSafeInteger(kv.id) || (kv.op !== "get" && kv.op !== "set")) return null;
		if (typeof kv.key !== "string" || !kv.key.length || kv.key.length > 200) return null;
		const scope = (KV_SCOPES as readonly unknown[]).includes(kv.scope) ? (kv.scope as FrameKvScope) : null;
		if (!scope) return null;
		let value: unknown = null;
		if (kv.op === "set") {
			try {
				const text = JSON.stringify(kv.value ?? null);
				if (text.length > FRAME_KV_MAX) return null;
				value = JSON.parse(text);
			} catch {
				return null;
			}
		}
		return { type: "kv", id: kv.id, op: kv.op, key: kv.key, scope, value };
	}
	if (msg.type === "shell") return { type: "shell" };
	return null;
}

/** The answer to a frame's `kv` message: the value (plain JSON), or what went wrong. */
export function frameReply(id: number, result: { ok: true; value: unknown } | { ok: false; error: string }): { yard: 1; type: "reply"; id: number; ok: boolean; value?: unknown; error?: string } {
	if (!result.ok) return { yard: 1, type: "reply", id, ok: false, error: result.error.slice(0, 300) };
	return { yard: 1, type: "reply", id, ok: true, value: frameData(result.value).payload };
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
