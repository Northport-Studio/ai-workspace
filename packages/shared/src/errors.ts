import { z } from "zod";

/** Thrown anywhere in a request path; the API maps it to `{ error, code }`. */
export class RequestError extends Error {
	constructor(
		public readonly status: number,
		public readonly code: string,
		message?: string,
		/** More fields for the body, next to `error` and `code` (`402 plan_required` names the plan: `{ plan }`; `409 runner_busy` lists the `work`). */
		public readonly extra?: Record<string, unknown>,
	) {
		super(message ?? code);
		this.name = "RequestError";
	}
}

export const ErrorBody = z.object({ error: z.string(), code: z.string(), plan: z.string().optional() }).meta({ id: "ErrorBody" });
export type ErrorBody = z.infer<typeof ErrorBody>;

export const notFound = (what = "not_found") => new RequestError(404, what);
export const forbidden = (code = "forbidden") => new RequestError(403, code);
export const unauthorized = (code = "unauthorized") => new RequestError(401, code);
export const badRequest = (code: string, message?: string) => new RequestError(400, code, message);
export const conflict = (code: string, message?: string) => new RequestError(409, code, message);
