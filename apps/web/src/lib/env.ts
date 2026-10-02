interface RuntimeConfig {
	apiUrl?: string;
}

// `static/config.js` sets this before the app loads, so one build can be pointed at any API.
const runtime = (globalThis as { __HORUS_CONFIG__?: RuntimeConfig }).__HORUS_CONFIG__;

/** API origin. The browser talks to it directly. */
export const API_URL: string = (runtime?.apiUrl ?? import.meta.env.VITE_PUBLIC_API_URL ?? "http://localhost:8787").replace(/\/$/, "");

/** Same origin over WebSocket. */
export const WS_URL: string = API_URL.replace(/^http/, "ws");
