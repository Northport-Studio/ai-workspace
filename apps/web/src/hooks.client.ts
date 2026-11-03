import type { HandleClientError } from "@sveltejs/kit/hooks";
import "@yard/shared/zod-jitless";

/** A crash in the browser: logged with the route it happened on, and its own message on the error page instead of "Internal Error". */
export const handleError: HandleClientError = ({ kind, error, event }) => {
	console.error(`[${kind}] ${event.route.id ?? event.url.pathname}:`, error);
	if (kind === "unknown" && error instanceof Error && error.message) return { message: error.message };
};
