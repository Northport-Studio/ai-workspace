/**
 * Frames: what a mod (or the AI in a chat) draws itself when the elements are not enough: a 3D viewer, a map, a page
 * of HTML, a whole board. It runs in an iframe with `sandbox="allow-scripts"` and no `allow-same-origin`, so it has an
 * opaque origin: no cookies, no storage of Yard's, no access to the parent's DOM. Its document carries a CSP that
 * allows only its own inline code and the mod's files, and no network unless the mod lists hosts under `needs`
 * (`network: host`). It hears its data and answers through `postMessage` (the frame SDK, `window.yard`): it calls
 * actions and gets their result, queries and watches entities, opens pages, keeps values in its mod's key–value cache.
 * The host checks every call against the mod's `needs`, and the API checks it again.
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

/**
 * The version of the frame SDK (`yard.version`). 2 added results, query, watch, open, me and theme; 3 added compose (a
 * sidebar of the app's own to write in: a title, the Docs editor with files and references, and the frame's fields);
 * 4 added project and image (where a project stands, its report, attachments and screenshots, and a picture of it);
 * 5 added start (the start box on a draft of the frame's), pick (the app's context picker), attachFile (a file dropped
 * in the frame, uploaded) and doc (a task's description in the Docs editor, drawn by the app over an element);
 * 6 added reply (the app's reply box to a project's agent, drawn over an element, with the composer's tools).
 */
export const FRAME_SDK_VERSION = 6;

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
 * The app's design tokens a frame gets as CSS variables (`var(--accent)`), so a mod's page looks like Yard and follows
 * light and dark mode. The host reads their values where it draws (they change with the theme) and passes them in.
 */
export const FRAME_TOKENS = [
	"bg", "bg-subtle", "canvas", "surface", "surface-hover", "surface-active", "line", "line-strong", "text", "text-muted", "scrim",
	"accent", "accent-hover", "accent-pressed", "accent-contrast", "accent-text", "accent-subtle", "focus",
	"ok", "ok-bg", "ok-text", "warn", "warn-bg", "warn-text", "danger", "danger-bg", "danger-text", "info", "info-bg", "info-text",
	"avatar-1", "avatar-2", "avatar-3", "avatar-4", "avatar-5", "avatar-6", "avatar-fg", "overlay-shadow",
	"radius-control", "radius-panel", "radius-full", "font-ui", "font-mono",
] as const;

/** A token's value as CSS may carry it inside a declaration: no braces, no semicolons, no tags, bounded. */
const TOKEN_VALUE = /^[^{};<>\\]{1,300}$/;

/** The `:root { --token: value }` rule of a frame's tokens; unknown names and unsafe values are dropped. */
export function frameTokenCss(tokens: Readonly<Record<string, string>> | undefined): string {
	if (!tokens) return "";
	const known = new Set<string>(FRAME_TOKENS);
	const decls = Object.entries(tokens)
		.filter(([name, value]) => known.has(name) && TOKEN_VALUE.test(value.trim()))
		.map(([name, value]) => `--${name}:${value.trim()}`);
	return decls.length ? `:root{${decls.join(";")}}` : "";
}

/** Who looks at a frame (`yard.me`): enough to say "you", never a secret. */
export type FrameMe = { id: string; name: string; handle?: string | null; admin?: boolean };

/** JSON that may sit inside a `<script>`: `<` is escaped so no `</script>` closes it early. */
const scriptJson = (value: unknown): string =>
	JSON.stringify(value ?? null)
		.replace(/</g, "\\u003c")
		.replace(/\u2028/g, "\\u2028")
		.replace(/\u2029/g, "\\u2029");

/**
 * The bridge every frame gets, first thing in its document:
 * - `yard.on("data", f)` hears the data the view hands it;
 * - `yard.call(action, with)` runs an action and resolves with its result (`{ needs_approval: true }` when a person
 *   has to approve it first), or rejects with why it was refused;
 * - `yard.query(kind, { where, sort, limit })` resolves with entities; `yard.watch(kind, f)` calls `f` on each change
 *   and returns a function that stops it;
 * - `yard.open(href)` opens a page of the app; `yard.me` is who looks, `yard.theme` is `light` or `dark`;
 * - `yard.compose(spec, onsubmit)` opens the app's sidebar to write in (`FrameCompose`; a frame has no forms). On
 *   submit, `onsubmit(values)` runs (`FrameComposed`): it returns nothing to close the sidebar, or an error (a string,
 *   or it throws) to show there. The promise resolves with the values once it closes, or null when it was cancelled;
 *   without `onsubmit` it closes on submit. The person has to have just clicked in the frame;
 * - `yard.project(id)` resolves with where a project stands (`FrameProject`), and `yard.image(project, path)` with one
 *   of its pictures as a `data:` URL; both only for a mod that may read projects;
 * - `yard.start({ text, refs, agent, flow, task })` opens the start box on a draft of its own (`FrameStart`) and
 *   resolves with the project made (`{ id, slug }`), or null when it was closed; `yard.pick({ title })` opens the
 *   app's context picker and resolves with what was picked (`{ ref, kind, label }`, `ref` an entity key); both only
 *   right after a click in the frame. `yard.attachFile(file)` uploads a file dropped in the frame and resolves with
 *   its `file:<path>` key (a drop is no click: what it is attached to is asked about with the call that attaches it);
 *   `yard.dropped(dataTransfer)` reads what was dropped from the app (a doc, a feedback entry, a block, a file of a
 *   repository, a link) and resolves with it as `yard.pick` does;
 * - `yard.doc(task, element)` draws the task's description doc in the Docs editor over `element`, following it as
 *   the frame scrolls and resizes, and sets the element's height to the editor's. The first time (no doc yet) it
 *   makes the doc, seeded with the task's details, and links it: that needs a click. Resolves with `{ docId, close }`;
 * - `yard.reply(project, element, { to, placeholder })` draws the app's reply box to the project's agent over
 *   `element` the same way: the composer's tools (`@`, files, a screenshot, `/`), and `to` (the agent it goes to)
 *   said in it. What is sent goes to the project's chat. Resolves with `{ close }`;
 * - `yard.resize(height)`, and `yard.kv.get(key, scope)` / `yard.kv.set(key, value, scope)` (scope `member` unless
 *   named: `project`, `org`).
 */
function bridge(me: FrameMe | null, theme: "light" | "dark"): string {
	return `<script>
(function(){var l={},last=null,n=0,w={},ws={},cs={},ds={};var ask=function(type,body){return new Promise(function(ok,no){var id=++n;w[id]={ok:ok,no:no};var m={yard:1,type:type,id:id};for(var k in body)m[k]=body[k];parent.postMessage(m,"*")})};var kv=function(op,k,v,s){return ask("kv",{op:op,key:String(k),value:v===undefined?null:v,scope:s||"member"})};var over=function(type,key,el,body){var at=function(){var r=el.getBoundingClientRect();return{x:r.left,y:r.top,w:r.width,h:r.height}};body.rect=at();return ask(type,body).then(function(v){var raf=0,send=function(){raf=0;parent.postMessage({yard:1,type:"docrect",task:key,rect:el.isConnected?at():null},"*")},queue=function(){if(!raf)raf=requestAnimationFrame(send)},ro=new ResizeObserver(queue);ro.observe(el);ro.observe(document.documentElement);addEventListener("scroll",queue,true);addEventListener("resize",queue);var mo=new MutationObserver(function(){if(!el.isConnected)stop()});mo.observe(document.body,{childList:true,subtree:true});var done=false,stop=function(){if(done)return;done=true;ro.disconnect();mo.disconnect();removeEventListener("scroll",queue,true);removeEventListener("resize",queue);if(ds[key]!==el)return;delete ds[key];parent.postMessage({yard:1,type:"docrect",task:key,rect:null},"*")};ds[key]=el;queue();return{v:v,close:stop}})};
window.yard={version:${FRAME_SDK_VERSION},me:${scriptJson(me)},theme:${scriptJson(theme)},on:function(t,f){(l[t]=l[t]||[]).push(f);if(t==="data"&&last!==null)try{f(last)}catch(x){console.error(x)}},call:function(a,v){return ask("call",{action:String(a),with:v||{}})},query:function(k,o){return ask("query",{kind:String(k),opts:o||{}})},watch:function(k,f){var id=++n;ws[id]=f;parent.postMessage({yard:1,type:"watch",id:id,kind:String(k)},"*");return function(){delete ws[id];parent.postMessage({yard:1,type:"unwatch",id:id},"*")}},open:function(h){parent.postMessage({yard:1,type:"open",href:String(h)},"*")},compose:function(s,f){return new Promise(function(ok,no){var id=++n;cs[id]=f;w[id]={ok:function(v){delete cs[id];ok(v)},no:function(x){delete cs[id];no(x)}};parent.postMessage({yard:1,type:"compose",id:id,spec:s||{}},"*")})},resize:function(h){parent.postMessage({yard:1,type:"resize",height:Number(h)||0},"*")},project:function(p){return ask("project",{project:String(p)})},image:function(p,f){return ask("image",{project:String(p),path:String(f)})},start:function(d){return ask("start",{draft:d||{}})},dropped:function(t){var g=function(k){try{return String(t&&t.getData(k)||"").slice(0,${FRAME_DROP_MAX})}catch(x){return""}};return ask("dropped",{drop:{items:g("application/x-yard-item"),uris:g("text/uri-list"),text:g("text/plain")}})},pick:function(o){return ask("pick",{opts:o||{}})},attachFile:function(f){return ask("attach",{file:f,name:String(f&&f.name||"file")})},doc:function(t,el){var task=String(t);return over("doc",task,el,{task:task}).then(function(r){return{docId:r.v&&r.v.docId||null,close:r.close}})},reply:function(p,el,o){var key="reply:"+String(p).replace(/^project:/,"");return over("replybox",key,el,{project:String(p),opts:o||{}}).then(function(r){return{close:r.close}})},kv:{get:function(k,s){return kv("get",k,null,s)},set:function(k,v,s){return kv("set",k,v,s)}}};
addEventListener("message",function(e){if(e.source!==parent||!e.data||e.data.yard!==1)return;var d=e.data;if(d.type==="reply"){var p=w[d.id];if(p){delete w[d.id];d.ok?p.ok(d.value):p.no(new Error(String(d.error||"failed")))}return}if(d.type==="docheight"){var de=ds[d.task];if(de)de.style.height=Math.max(0,Number(d.height)||0)+"px";return}if(d.type==="change"){var f=ws[d.id];if(f)try{f(d.payload)}catch(x){console.error(x)}return}if(d.type==="submit"){var g=cs[d.id],id=d.id,done=function(x){parent.postMessage({yard:1,type:"submitted",id:id,error:x?String(x&&x.message||x):null},"*")};Promise.resolve().then(function(){return g?g(d.payload):null}).then(function(r){done(typeof r==="string"&&r?r:null)},done);return}if(d.type==="theme"){window.yard.theme=d.payload&&d.payload.theme||window.yard.theme;document.documentElement.setAttribute("data-theme",window.yard.theme);var st=document.getElementById("yard-tokens");if(st&&d.payload&&typeof d.payload.css==="string")st.textContent=d.payload.css}if(d.type==="data")last=d.payload;(l[d.type]||[]).forEach(function(f){try{f(d.payload)}catch(x){console.error(x)}})});
var fit=function(){parent.postMessage({yard:1,type:"resize",height:Math.ceil(document.documentElement.scrollHeight)},"*")};addEventListener("load",fit);if(window.ResizeObserver)new ResizeObserver(fit).observe(document.documentElement);parent.postMessage({yard:1,type:"ready"},"*");})();
</script>`;
}

/**
 * The document of a frame, written over the shell (`FRAME_SHELL`): the CSP, the bridge, the app's tokens, and either
 * the mod's script by URL or HTML (written in the view, or a mod file inlined by `inlineFrameFile`). The frame's code
 * never shares a document with Yard; its height follows its content (it says so by message) unless the host fills it.
 */
export function frameDocument(input: { scriptUrl?: string; html?: string; assetOrigin: string | null; theme: "light" | "dark"; network?: readonly string[]; tokens?: Readonly<Record<string, string>>; me?: FrameMe | null }): string {
	const body = input.scriptUrl !== undefined ? `<script src="${escapeAttr(input.scriptUrl)}"></script>` : (input.html ?? "");
	const base = `html,body{margin:0;font:13px var(--font-ui,system-ui),sans-serif;background:transparent;color:var(--text,CanvasText)}`;
	return `<!doctype html><html data-theme="${input.theme}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${escapeAttr(frameCsp(input.assetOrigin, input.network))}"><meta name="color-scheme" content="${input.theme}">${bridge(input.me ?? null, input.theme)}<style id="yard-tokens">${frameTokenCss(input.tokens)}</style><style>${base}</style></head><body>${body}</body></html>`;
}

/** A path inside a mod, resolved from the folder of `from`: `./x.js`, `../shared/a.css`, `x.js`. Null when it leaves the mod. */
function resolveModPath(from: string, ref: string): string | null {
	if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(ref) || ref.startsWith("/")) return null;
	const parts = from.split("/").slice(0, -1);
	for (const part of ref.split(/[?#]/)[0]!.split("/")) {
		if (part === "" || part === ".") continue;
		if (part === "..") {
			if (!parts.length) return null;
			parts.pop();
		} else parts.push(part);
	}
	return parts.join("/");
}

/** Text that goes inside `<script>` or `<style>` without closing it early. */
const inlineSafe = (text: string, tag: "script" | "style"): string => text.replace(new RegExp(`</(${tag})`, "gi"), "<\\/$1");

/**
 * A mod's frame file (`frame: { src }`) as the HTML its frame shows, built from the mod's own files so it works the
 * same for a mod of the repo and one imported at runtime (from GitHub, a draft, `mod_source`):
 * - `.html`: its body, with `<script src>` and `<link rel="stylesheet" href>` that name the mod's files inlined, and
 *   any other reference to a script or stylesheet dropped (the CSP would refuse it anyway);
 * - `.js`: the script, run in an empty page.
 * Null when the file is not in the mod.
 */
export function inlineFrameFile(files: Readonly<Record<string, string>>, src: string): string | null {
	const path = resolveModPath("", src);
	const text = path ? files[path] : undefined;
	if (path == null || text == null) return null;
	if (path.endsWith(".js") || path.endsWith(".mjs")) return `<script>${inlineSafe(text, "script")}</script>`;
	if (!path.endsWith(".html") && !path.endsWith(".htm")) return null;
	const linked = (ref: string): string | null => {
		const target = resolveModPath(path, ref);
		return target != null && files[target] != null ? files[target]! : null;
	};
	return text
		.replace(/<!doctype[^>]*>/gi, "")
		.replace(/<\/?(html|head|body)\b[^>]*>/gi, "")
		.replace(/<meta\b[^>]*>/gi, "")
		.replace(/<title>[\s\S]*?<\/title>/gi, "")
		.replace(/<script\b([^>]*)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (_m, _a, ref: string) => {
			const code = linked(ref);
			return code == null ? "" : `<script>${inlineSafe(code, "script")}</script>`;
		})
		.replace(/<link\b[^>]*>/gi, (tag) => {
			if (!/\brel\s*=\s*["']?stylesheet/i.test(tag)) return "";
			const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
			const css = href ? linked(href) : null;
			return css == null ? "" : `<style>${inlineSafe(css, "style")}</style>`;
		})
		.trim();
}

/** Every frame file the views of a mod name (`frame: { src }`), inlined: what a page loads to draw them. */
export function modFrames(files: Readonly<Record<string, string>>, views: readonly { view: unknown }[]): Record<string, string> {
	const out: Record<string, string> = {};
	const visit = (node: unknown): void => {
		if (!node || typeof node !== "object") return;
		if (Array.isArray(node)) return node.forEach(visit);
		// As written (`frame: { src }`) or as checked (`{ type: "frame", src }`).
		const raw = node as { frame?: { src?: unknown }; type?: unknown; src?: unknown };
		const frame = raw.type === "frame" ? raw : raw.frame;
		if (frame && typeof frame === "object" && typeof frame.src === "string" && !(frame.src in out)) {
			const html = inlineFrameFile(files, frame.src);
			if (html != null) out[frame.src] = html;
		}
		for (const value of Object.values(node)) visit(value);
	};
	for (const { view } of views) visit(view);
	return out;
}

/** What the renderer sends the shell once it says `shell`: the frame's whole document. */
export function frameShellMessage(doc: string): { yard: 1; type: "document"; html: string } {
	return { yard: 1, type: "document", html: doc };
}

/** How a frame asks for entities: filter by component fields, sort by one, and how many (at most 500). */
export type FrameQuery = { where?: Record<string, unknown>; sort?: string; limit?: number };

/**
 * Where a project stands, for a frame that may read projects (`yard.project(id)`): its progress file as steps, the
 * agent's report, the files people attached and the pictures in `.yard/screenshots/` and `uploads/` (newest first).
 * A picture's bytes come from `yard.image(project, path)`, since a frame cannot load the app's files itself.
 */
export type FrameProject = {
	id: string;
	slug: string;
	title: string;
	/** `working`, `awaiting_input`, `done`, `error`, `closed`… as the project's Status says. */
	state: string;
	href: string;
	progress: { state: string | null; lastAction: string | null; updated: string | null; done: number; total: number; phases: { title: string | null; steps: { text: string; status: string }[] }[] } | null;
	criteria: { done: number; total: number };
	report: { markdown: string; updatedAt: string | null } | null;
	attachments: { name: string; size: number; path: string; attachedAt: string }[];
	screenshots: string[];
	/** The latest messages of its chat, oldest first (a few, each cut short). */
	chat: { role: "user" | "agent"; who: string; text: string; at: string | null }[];
	/** The files its branches changed from their bases, by repository (its directory name). */
	changes: { repo: string; path: string; status: string; additions: number; deletions: number }[];
};

/**
 * What a frame starts work from (`yard.start`): the start box opens on it, prefilled, and the person edits and sends
 * it. `refs` are entity keys (`feedback:fb_1`, `doc:doc_x`, `file:uploads/a.png`), shown as chips; `agent` picks who
 * works on it (a model) and where it runs (a runner; none: the workspace's computer); `flow` is spec first or direct;
 * `task` is the task the project it makes is linked to.
 */
export type FrameStart = {
	text: string;
	refs: string[];
	/** Who works on it: the agent (`claude-code`, `codex`), its model and the machine it runs on (unset: the workspace's). */
	agent: { provider: string | null; model: string | null; runnerId: string | null } | null;
	flow: "spec" | "direct" | null;
	task: string | null;
};
/** What a frame asks to pick (`yard.pick`): the picker's heading. It resolves to the entity keys picked. */
export type FramePick = { title: string | null };
/** Where a frame's element is, in the frame's own viewport (CSS pixels). */
export type FrameRect = { x: number; y: number; w: number; h: number };

/** The longest text a frame starts work with (a ticket's details are at most 40,000). */
export const FRAME_START_TEXT_MAX = 40_000;
/** At most this many chips on a start. */
export const FRAME_START_REFS_MAX = 50;
/** What a drop on a frame carried (`yard.dropped`): the app's own items, links and text, as the drag gave them. */
export interface FrameDrop {
	items: string;
	uris: string;
	text: string;
}
/** Each part of a drop is read up to this many characters. */
export const FRAME_DROP_MAX = 200_000;

/** A file a frame uploads (`yard.attachFile`) is at most this big, as any upload. */
export const FRAME_FILE_MAX = 200 * 1024 * 1024;
/** A task a frame names: its entity key (`task:<id>`) or its id. */
const TASK_REF = /^(task:)?[A-Za-z0-9_-]{1,64}$/;
/** What the app draws over a frame's element, as the rect and height messages name it: a task's doc, or `reply:<project>`. */
const OVERLAY_KEY = /^(task:|reply:)?[A-Za-z0-9_-]{1,100}$/;

/** The reply box a frame asks for (`yard.reply`): who reads what is sent (`Claude Code · Opus 5.5`), and its hint. */
export type FrameReply = { to: string | null; placeholder: string | null };
const ENTITY_KEY = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*:[^\s]/;
const shortText = (value: unknown, max = 100): string | null => (typeof value === "string" && value.trim() && value.length <= max ? value.trim() : null);

/** A start as the host takes it: only the shapes it knows, bounded; null when it is not an object. */
export function readFrameStart(raw: Record<string, unknown> | null): FrameStart | null {
	if (!raw) return null;
	const refs = Array.isArray(raw.refs) ? raw.refs.filter((ref): ref is string => typeof ref === "string" && ref.length <= 700 && ENTITY_KEY.test(ref)) : [];
	const agent = raw.agent && typeof raw.agent === "object" && !Array.isArray(raw.agent) ? (raw.agent as Record<string, unknown>) : null;
	const task = typeof raw.task === "string" && TASK_REF.test(raw.task) ? raw.task.replace(/^task:/, "") : null;
	return {
		text: typeof raw.text === "string" ? raw.text.slice(0, FRAME_START_TEXT_MAX) : "",
		refs: [...new Set(refs)].slice(0, FRAME_START_REFS_MAX),
		agent: agent ? { provider: shortText(agent.provider), model: shortText(agent.model), runnerId: shortText(agent.runnerId) } : null,
		flow: raw.flow === "spec" || raw.flow === "direct" ? raw.flow : null,
		task,
	};
}

const readRect = (raw: unknown): FrameRect | null => {
	if (!raw || typeof raw !== "object") return null;
	const r = raw as Record<string, unknown>;
	const n = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : null);
	const x = n(r.x, -100_000, 100_000);
	const y = n(r.y, -100_000, 100_000);
	const w = n(r.w, 0, 20_000);
	const h = n(r.h, 0, 100_000);
	return x === null || y === null || w === null || h === null ? null : { x, y, w, h };
};

/** A picture a frame shows (`yard.image`) is at most this big; a bigger one is refused. */
export const FRAME_IMAGE_MAX = 6 * 1024 * 1024;
/** A project a frame names: its entity id (`project:<id>`) or its id. */
const PROJECT_REF = /^(project:)?[A-Za-z0-9_-]{1,100}$/;

/** One choice of a compose field: what it sends, what it says, the group it is listed under and a line under it. */
export type FrameComposeOption = { value: string; label: string; group?: string; hint?: string };

/**
 * A field of the compose sidebar besides its title and text: a `select` (a list), a `choice` (a row of buttons) or a
 * `toggle` (on or off). Its value comes back under its `name`.
 */
export type FrameComposeField =
	| { name: string; label: string; type: "select" | "choice"; value: string; options: FrameComposeOption[]; hint?: string }
	| { name: string; label: string; type: "toggle"; value: boolean; hint?: string };

/** A text of the compose sidebar: what its label says, what it shows while empty, and what it starts with. */
export type FrameComposeText = { label: string; placeholder: string; value: string };

/**
 * What a frame asks to write (`yard.compose(spec)`): the sidebar's heading and submit button, a one-line title, a
 * markdown text written in the Docs editor (files, images and references go in as `[[kind:target]](label)`), and its
 * own fields. A title or text left out is not shown.
 */
export type FrameCompose = { heading: string; submit: string; title: FrameComposeText | null; body: FrameComposeText | null; fields: FrameComposeField[] };

/** What the sidebar sends back on submit: the title, the markdown and each field's value by name. */
export type FrameComposed = { title: string; body: string; fields: Record<string, string | boolean> };

/** The longest title and text a compose sidebar takes (a ticket's: 300 and 40,000). */
export const FRAME_COMPOSE_TITLE_MAX = 300;
export const FRAME_COMPOSE_BODY_MAX = 40_000;
/** A compose spec is at most this much as JSON: its text may start as long as a ticket's. */
const FRAME_COMPOSE_MAX = 64_000;
const FIELD_NAME = /^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/;

const clip = (value: unknown, max: number): string | undefined => (typeof value === "string" ? value.slice(0, max) : undefined);

function composeText(raw: unknown, max: number, label: string): FrameComposeText | null {
	if (raw === true) return { label, placeholder: "", value: "" };
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
	const t = raw as { label?: unknown; placeholder?: unknown; value?: unknown };
	return { label: clip(t.label, 80) ?? label, placeholder: clip(t.placeholder, 200) ?? "", value: clip(t.value, max) ?? "" };
}

function composeField(raw: unknown): FrameComposeField | null {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
	const f = raw as { name?: unknown; label?: unknown; type?: unknown; value?: unknown; options?: unknown; hint?: unknown };
	if (typeof f.name !== "string" || !FIELD_NAME.test(f.name)) return null;
	const label = clip(f.label, 80) ?? f.name;
	const hint = clip(f.hint, 200);
	if (f.type === "toggle") return { name: f.name, label, type: "toggle", value: f.value === true, ...(hint ? { hint } : {}) };
	if (f.type !== "select" && f.type !== "choice") return null;
	const options: FrameComposeOption[] = (Array.isArray(f.options) ? f.options : []).slice(0, 200).flatMap((o: unknown) => {
		if (!o || typeof o !== "object") return [];
		const opt = o as { value?: unknown; label?: unknown; group?: unknown; hint?: unknown };
		const value = typeof opt.value === "string" || typeof opt.value === "number" ? String(opt.value).slice(0, 200) : null;
		if (value == null) return [];
		const group = clip(opt.group, 80);
		const line = clip(opt.hint, 200);
		return [{ value, label: clip(opt.label, 120) ?? value, ...(group ? { group } : {}), ...(line ? { hint: line } : {}) }];
	});
	const given = typeof f.value === "string" || typeof f.value === "number" ? String(f.value) : "";
	const value = options.some((o) => o.value === given) ? given : (options[0]?.value ?? "");
	return { name: f.name, label, type: f.type, value, options, ...(hint ? { hint } : {}) };
}

/** A compose spec as the host draws it: only the shapes it knows, bounded; null when it is not an object. */
export function readFrameCompose(raw: unknown): FrameCompose | null {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
	const s = raw as { heading?: unknown; submit?: unknown; title?: unknown; body?: unknown; fields?: unknown };
	const seen = new Set<string>();
	const fields = (Array.isArray(s.fields) ? s.fields : []).slice(0, 12).flatMap((f) => {
		const field = composeField(f);
		if (!field || seen.has(field.name)) return [];
		seen.add(field.name);
		return [field];
	});
	return {
		heading: clip(s.heading, 120)?.trim() || "Write",
		submit: clip(s.submit, 40)?.trim() || "Done",
		title: composeText(s.title, FRAME_COMPOSE_TITLE_MAX, "Title"),
		body: composeText(s.body, FRAME_COMPOSE_BODY_MAX, "Details"),
		fields,
	};
}

/** What a frame may say to the renderer. Anything else is ignored. */
export type FrameMessage =
	| { type: "shell" }
	| { type: "call"; id?: number; action: string; with: Record<string, unknown> }
	| { type: "query"; id: number; kind: string; opts: FrameQuery }
	| { type: "watch"; id: number; kind: string }
	| { type: "unwatch"; id: number }
	| { type: "open"; href: string }
	| { type: "compose"; id: number; spec: FrameCompose }
	| { type: "submitted"; id: number; error: string | null }
	| { type: "resize"; height: number }
	| { type: "project"; id: number; project: string }
	| { type: "image"; id: number; project: string; path: string }
	| { type: "start"; id: number; draft: FrameStart }
	| { type: "pick"; id: number; opts: FramePick }
	| { type: "attach"; id: number; file: Blob; name: string }
	| { type: "dropped"; id: number; drop: FrameDrop }
	| { type: "doc"; id: number; task: string; rect: FrameRect }
	| { type: "docrect"; task: string; rect: FrameRect | null }
	| { type: "replybox"; id: number; project: string; key: string; opts: FrameReply; rect: FrameRect }
	| { type: "ready" }
	| { type: "kv"; id: number; op: "get" | "set"; key: string; scope: FrameKvScope; value: unknown };

/** Whose value a frame reads or writes: the person's own, the project's or the org's (the API checks who may write). */
export type FrameKvScope = "member" | "project" | "org";
const KV_SCOPES: readonly FrameKvScope[] = ["member", "project", "org"];

/** A frame keeps at most this much in one value (it goes as JSON). */
export const FRAME_KV_MAX = 64_000;
/** A frame sends at most this much with one call or query (as JSON). */
export const FRAME_ARGS_MAX = 32_000;
/** An entity kind a frame names: `task`, `project`, `notes.board`. */
const KIND = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$/;

const isId = (id: unknown): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0;
const plainObject = (value: unknown, max = FRAME_ARGS_MAX): Record<string, unknown> | null => {
	if (!value || typeof value !== "object" || Array.isArray(value)) return null;
	try {
		const json = JSON.stringify(value);
		return json.length > max ? null : (JSON.parse(json) as Record<string, unknown>);
	} catch {
		return null;
	}
};

/** Reads a message from a frame: only from that frame's window, only the shapes it may send. */
export function readFrameMessage(data: unknown): FrameMessage | null {
	if (!data || typeof data !== "object" || (data as { yard?: unknown }).yard !== 1) return null;
	const msg = data as { type?: unknown; id?: unknown; action?: unknown; with?: unknown; height?: unknown; kind?: unknown; opts?: unknown; href?: unknown; spec?: unknown; error?: unknown; drop?: unknown };
	if (msg.type === "compose" && isId(msg.id)) {
		const spec = readFrameCompose(plainObject(msg.spec ?? {}, FRAME_COMPOSE_MAX));
		return spec ? { type: "compose", id: msg.id, spec } : null;
	}
	if (msg.type === "start" && isId(msg.id)) {
		const draft = readFrameStart(plainObject((data as { draft?: unknown }).draft ?? {}, FRAME_START_TEXT_MAX + 40_000));
		return draft ? { type: "start", id: msg.id, draft } : null;
	}
	if (msg.type === "dropped" && isId(msg.id)) {
		const drop = plainObject(msg.drop ?? {}, 3 * FRAME_DROP_MAX + 1_000);
		const read = (key: string) => (drop && typeof drop[key] === "string" ? (drop[key] as string).slice(0, FRAME_DROP_MAX) : "");
		return drop ? { type: "dropped", id: msg.id, drop: { items: read("items"), uris: read("uris"), text: read("text") } } : null;
	}
	if (msg.type === "pick" && isId(msg.id)) {
		const opts = plainObject(msg.opts ?? {});
		return opts ? { type: "pick", id: msg.id, opts: { title: shortText(opts.title, 120) } } : null;
	}
	if (msg.type === "attach" && isId(msg.id)) {
		const { file, name } = data as { file?: unknown; name?: unknown };
		if (typeof Blob === "undefined" || !(file instanceof Blob) || file.size > FRAME_FILE_MAX) return null;
		const clean = typeof name === "string" ? name.replace(/[/\\\u0000-\u001f]/g, "").trim().slice(0, 200) : "";
		return { type: "attach", id: msg.id, file, name: clean || "file" };
	}
	if (msg.type === "doc" || msg.type === "docrect") {
		const { task, rect } = data as { task?: unknown; rect?: unknown };
		if (typeof task !== "string" || !OVERLAY_KEY.test(task)) return null;
		const id = task.replace(/^task:/, "");
		if (msg.type === "docrect") return { type: "docrect", task: id, rect: rect === null ? null : readRect(rect) };
		const at = readRect(rect);
		return isId(msg.id) && at && TASK_REF.test(task) ? { type: "doc", id: msg.id, task: id, rect: at } : null;
	}
	if (msg.type === "replybox" && isId(msg.id)) {
		const { project, rect } = data as { project?: unknown; rect?: unknown };
		const opts = plainObject(msg.opts ?? {});
		const at = readRect(rect);
		if (typeof project !== "string" || !PROJECT_REF.test(project) || !opts || !at) return null;
		const id = project.replace(/^project:/, "");
		return { type: "replybox", id: msg.id, project: id, key: `reply:${id}`, opts: { to: shortText(opts.to, 120), placeholder: shortText(opts.placeholder, 200) }, rect: at };
	}
	if (msg.type === "submitted" && isId(msg.id)) return { type: "submitted", id: msg.id, error: typeof msg.error === "string" && msg.error ? msg.error.slice(0, 300) : null };
	if (msg.type === "call" && typeof msg.action === "string" && msg.action.length <= 200) {
		const given = msg.with && typeof msg.with === "object" && !Array.isArray(msg.with);
		const args = given ? plainObject(msg.with) : {};
		if (!args) return null;
		return isId(msg.id) ? { type: "call", id: msg.id, action: msg.action, with: args } : { type: "call", action: msg.action, with: args };
	}
	if (msg.type === "query" && isId(msg.id) && typeof msg.kind === "string" && KIND.test(msg.kind) && msg.kind.length <= 100) {
		const opts = msg.opts === undefined ? {} : plainObject(msg.opts);
		if (!opts) return null;
		const query: FrameQuery = {};
		if (opts.where && typeof opts.where === "object" && !Array.isArray(opts.where)) query.where = opts.where as Record<string, unknown>;
		if (typeof opts.sort === "string" && opts.sort.length <= 100) query.sort = opts.sort;
		if (typeof opts.limit === "number" && Number.isFinite(opts.limit)) query.limit = Math.max(1, Math.min(500, Math.round(opts.limit)));
		return { type: "query", id: msg.id, kind: msg.kind, opts: query };
	}
	if (msg.type === "watch" && isId(msg.id) && typeof msg.kind === "string" && KIND.test(msg.kind) && msg.kind.length <= 100) return { type: "watch", id: msg.id, kind: msg.kind };
	if (msg.type === "unwatch" && isId(msg.id)) return { type: "unwatch", id: msg.id };
	if (msg.type === "open" && typeof msg.href === "string" && msg.href.startsWith("/") && !msg.href.startsWith("//") && msg.href.length <= 500) return { type: "open", href: msg.href };
	if (msg.type === "resize" && typeof msg.height === "number" && Number.isFinite(msg.height)) return { type: "resize", height: Math.max(40, Math.min(2000, Math.round(msg.height))) };
	if (msg.type === "ready") return { type: "ready" };
	if (msg.type === "project" || msg.type === "image") {
		const ref = data as { id?: unknown; project?: unknown; path?: unknown };
		if (!isId(ref.id) || typeof ref.project !== "string" || !PROJECT_REF.test(ref.project)) return null;
		const project = ref.project.replace(/^project:/, "");
		if (msg.type === "project") return { type: "project", id: ref.id, project };
		const path = ref.path;
		if (typeof path !== "string" || !path || path.length > 1000 || path.startsWith("/") || path.split("/").includes("..")) return null;
		return { type: "image", id: ref.id, project, path };
	}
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

/** The answer to a frame's `call`, `query` or `kv` message: the value (plain JSON), or what went wrong. */
export function frameReply(id: number, result: { ok: true; value: unknown } | { ok: false; error: string }): { yard: 1; type: "reply"; id: number; ok: boolean; value?: unknown; error?: string } {
	if (!result.ok) return { yard: 1, type: "reply", id, ok: false, error: result.error.slice(0, 300) };
	return { yard: 1, type: "reply", id, ok: true, value: frameData(result.value).payload };
}

/** The person submitted a frame's compose sidebar: its values, for the frame's `onsubmit` (it answers `submitted`). */
export function frameSubmit(id: number, values: FrameComposed): { yard: 1; type: "submit"; id: number; payload: FrameComposed } {
	return { yard: 1, type: "submit", id, payload: frameData(values).payload as FrameComposed };
}

/** How tall the Docs editor over a frame's element is (`yard.doc`): the bridge sets the element's height to it. */
export function frameDocHeight(task: string, height: number): { yard: 1; type: "docheight"; task: string; height: number } {
	return { yard: 1, type: "docheight", task, height: Math.max(0, Math.min(100_000, Math.round(height))) };
}

/** A change a frame watches (`yard.watch`): sent to the watcher by its id. */
export function frameChange(id: number, payload: unknown): { yard: 1; type: "change"; id: number; payload: unknown } {
	return { yard: 1, type: "change", id, payload: frameData(payload).payload };
}

/** The theme changed: the new name and its tokens, which the bridge swaps in place. */
export function frameTheme(theme: "light" | "dark", tokens: Readonly<Record<string, string>> | undefined): { yard: 1; type: "theme"; payload: { theme: "light" | "dark"; css: string } } {
	return { yard: 1, type: "theme", payload: { theme, css: frameTokenCss(tokens) } };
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
