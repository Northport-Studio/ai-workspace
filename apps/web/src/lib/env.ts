/** API origin, baked in at build time. The browser talks to it directly. */
export const API_URL: string = (import.meta.env.VITE_PUBLIC_API_URL ?? "http://localhost:8787").replace(/\/$/, "");

/** Same origin over WebSocket. */
export const WS_URL: string = API_URL.replace(/^http/, "ws");
