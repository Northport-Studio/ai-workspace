// Before any schema: the window's CSP forbids eval (apps/server/src/desktop/server.ts).
import "@yard/shared/zod-jitless";
import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";

// Last resort, in plain DOM: an error that stops Svelte from drawing at all still shows on the screen, so it can be
// copied and reported. The app's own log (TraceLog) has it too when it can still draw.
const shown = new Set<string>();
function showFatal(text: string): void {
	if (shown.has(text) || shown.size > 5) return;
	shown.add(text);
	let box = document.getElementById("fatal");
	if (!box) {
		box = document.createElement("pre");
		box.id = "fatal";
		box.style.cssText = "position:fixed;left:8px;right:8px;bottom:8px;max-height:40vh;overflow:auto;margin:0;padding:10px;z-index:9999;white-space:pre-wrap;font:12px ui-monospace,monospace;background:#2b0f0f;color:#ffd9d6;border-radius:8px;user-select:text";
		document.body.appendChild(box);
	}
	box.textContent = `${box.textContent ? `${box.textContent}\n` : "Yard hit an error (select and copy this into the chat):\n"}${text}`;
}
addEventListener("error", (e) => showFatal(`${e.message}${e.error instanceof Error && e.error.stack ? `\n${e.error.stack}` : ""}`));
addEventListener("unhandledrejection", (e) => showFatal(e.reason instanceof Error ? `${e.reason.message}\n${e.reason.stack ?? ""}` : String(e.reason)));

mount(App, { target: document.getElementById("app")! });
