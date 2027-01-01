/**
 * Versioned JSON column shapes (sub-plan D, DM3 / risk R8). Every JSON column the item model keeps has a `v` and a
 * `normalize<X>()` that reads any shape the column has ever held (today's unversioned rows and `{v:1,…}`) and returns
 * the current one. A normaliser throws `NormalizeError` for a value it cannot read; `tryNormalize` turns that into a
 * result, which is what the dry-run scan job counts (it must find 0 before the item backfill, DM11). Pure: no I/O.
 */
import type { z } from "zod";

/** The version every normaliser writes today. A row with a higher `v` came from a newer build and is not read. */
export const SHAPE_VERSION = 1 as const;

export type V1<T> = { v: typeof SHAPE_VERSION } & T;

export class NormalizeError extends Error {
	constructor(
		/** Which shape it was (`progress`, `crew`…), for the scan job's counts. */
		readonly shape: string,
		message: string,
	) {
		super(`${shape}: ${message}`);
		this.name = "NormalizeError";
	}
}

export type NormalizeResult<T> = { ok: true; value: T } | { ok: false; shape: string; error: string };

/** Runs a normaliser and returns what it read or why it could not, never throwing for an unreadable value. */
export function tryNormalize<T>(normalize: (x: unknown) => T, x: unknown): NormalizeResult<T> {
	try {
		return { ok: true, value: normalize(x) };
	} catch (e) {
		if (e instanceof NormalizeError) return { ok: false, shape: e.shape, error: e.message };
		throw e;
	}
}

export function isRecord(x: unknown): x is Record<string, unknown> {
	return typeof x === "object" && x !== null && !Array.isArray(x);
}

/**
 * Splits a stored value into its version and its body. Unversioned (no `v`, or not an object): version 0, the value as
 * it is. A `v` that is not a known version throws.
 */
export function unwrap(shape: string, x: unknown): { version: 0 | 1; body: unknown } {
	if (!isRecord(x) || !("v" in x)) return { version: 0, body: x };
	const { v, ...body } = x;
	if (v === SHAPE_VERSION) return { version: 1, body };
	throw new NormalizeError(shape, `unknown version ${JSON.stringify(v)}`);
}

/** Parses with a schema, throwing `NormalizeError` with the first issue's path and message. */
export function parseWith<S extends z.ZodType>(shape: string, schema: S, x: unknown): z.infer<S> {
	const r = schema.safeParse(x);
	if (r.success) return r.data;
	const issue = r.error.issues[0];
	const at = issue && issue.path.length > 0 ? ` at ${issue.path.join(".")}` : "";
	throw new NormalizeError(shape, `${issue?.message ?? "invalid"}${at}`);
}
