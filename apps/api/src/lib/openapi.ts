import { ErrorBody } from "@horus/shared";
import type { z } from "zod";

/** JSON request body for `createRoute`. */
export const jsonBody = <T extends z.ZodType>(schema: T) => ({
	required: true as const,
	content: { "application/json": { schema } },
});

/** JSON response for `createRoute`. */
export const jsonRes = <T extends z.ZodType>(schema: T, description = "OK") => ({
	description,
	content: { "application/json": { schema } },
});

/** Error responses every route may return; handlers throw `RequestError`. */
export const errorResponses = {
	400: jsonRes(ErrorBody, "Invalid request"),
	401: jsonRes(ErrorBody, "Not signed in"),
	403: jsonRes(ErrorBody, "Not allowed"),
	404: jsonRes(ErrorBody, "Not found"),
	409: jsonRes(ErrorBody, "Conflict"),
	429: jsonRes(ErrorBody, "Too many attempts"),
} as const;
