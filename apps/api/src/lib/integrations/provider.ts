import { RequestError } from "@yard/shared";
import type { Env } from "../../env.ts";

/**
 * What the API knows how to do with one outside service. A driver holds all of
 * a provider's code; `index.ts` registers it under its id and nothing else in
 * the API names a provider. Every method gets the resolved key per call: a
 * driver keeps no key.
 */
export interface IntegrationDriver {
	/** Checks a key with the service before it is stored. Throws a `RequestError` with the service's refusal. */
	verify(key: string): Promise<{ warning?: string } | void>;
	/** Speech to text (capability `dictation`). The audio is passed through, never kept. */
	transcribe?(key: string, audio: Buffer, mimeType: string): Promise<string>;
}

export type DriverFactory = (env: Env) => IntegrationDriver;

/** `fetch` with a timeout, failing as a 502 that names the service. */
export async function serviceFetch(name: string, url: string, init: RequestInit = {}, timeoutMs = 60_000): Promise<Response> {
	try {
		return await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
	} catch {
		throw new RequestError(502, "integration_failed", `${name} could not be reached.`);
	}
}
