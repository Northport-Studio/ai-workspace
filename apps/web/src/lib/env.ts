interface RuntimeConfig {
	apiUrl?: string;
}

// `static/config.js` sets this before the app loads, so one build can be pointed at any API.
const runtime = (globalThis as { __YARD_CONFIG__?: RuntimeConfig }).__YARD_CONFIG__;

/** The API's base URL, absolute: a path (`/api`, behind the dev server's proxy) is on the page's own origin. */
export function apiUrl(raw: string, origin: string | undefined): string {
	const absolute = raw.startsWith("/") && origin ? new URL(raw, origin).href : raw;
	return absolute.replace(/\/$/, "");
}

/** API origin. The browser talks to it directly. */
export const API_URL: string = apiUrl(runtime?.apiUrl ?? import.meta.env.VITE_PUBLIC_API_URL ?? "http://localhost:8787", globalThis.location?.origin);

/** Same origin over WebSocket. */
export const WS_URL: string = API_URL.replace(/^http/, "ws");
