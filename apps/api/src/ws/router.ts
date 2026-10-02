import type { ServerWebSocket } from "bun";

/**
 * One WebSocket endpoint. `upgrade` authenticates the request and returns the
 * per-connection data, or a `Response` to refuse.
 */
export interface WsRoute<D> {
	name: string;
	match(url: URL): Record<string, string> | null;
	upgrade(req: Request, params: Record<string, string>): Promise<D | Response> | D | Response;
	open?(ws: ServerWebSocket<WsData>, data: D): void | Promise<void>;
	message?(ws: ServerWebSocket<WsData>, data: D, message: string | Buffer): void | Promise<void>;
	close?(ws: ServerWebSocket<WsData>, data: D, code: number, reason: string): void | Promise<void>;
}

export interface WsData {
	route: WsRoute<unknown>;
	data: unknown;
}

/** `/ws/a/:id/b` style matcher. */
export function pathMatcher(pattern: string): (url: URL) => Record<string, string> | null {
	const parts = pattern.split("/").filter(Boolean);
	return (url) => {
		const segs = url.pathname.split("/").filter(Boolean);
		if (segs.length !== parts.length) return null;
		const params: Record<string, string> = {};
		for (let i = 0; i < parts.length; i++) {
			const p = parts[i]!;
			const s = segs[i]!;
			if (p.startsWith(":")) params[p.slice(1)] = decodeURIComponent(s);
			else if (p !== s) return null;
		}
		return params;
	};
}

const guard = async (label: string, fn: () => void | Promise<void>) => {
	try {
		await fn();
	} catch (err) {
		console.error(JSON.stringify({ tag: "ws_error", at: label, error: String(err) }));
	}
};

export const websocketHandlers = {
	open(ws: ServerWebSocket<WsData>) {
		const { route, data } = ws.data;
		return guard(`${route.name}.open`, () => route.open?.(ws, data));
	},
	message(ws: ServerWebSocket<WsData>, message: string | Buffer) {
		const { route, data } = ws.data;
		return guard(`${route.name}.message`, () => route.message?.(ws, data, message));
	},
	close(ws: ServerWebSocket<WsData>, code: number, reason: string) {
		const { route, data } = ws.data;
		return guard(`${route.name}.close`, () => route.close?.(ws, data, code, reason));
	},
};
