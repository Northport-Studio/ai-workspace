import { RequestError } from "@yard/shared";
import type { IntegrationJobInput, IntegrationJobType } from "@yard/shared/contract";
import type { Env } from "../../env.ts";

/** A job as a driver is asked to start it: Yard's input, with every input file already uploaded (the provider's ids). */
export interface DriverJobInput extends Omit<IntegrationJobInput, "refs" | "source" | "startFrame" | "endFrame"> {
	refs?: string[];
	source?: string;
	startFrame?: string;
	endFrame?: string;
	/** Yard's opaque id of the person, for the provider's abuse tracking (never an email). */
	userId: string;
}

/** Where a generation stands. `files` only once it is `done`: download links that expire, never stored. */
export interface DriverJobPoll {
	state: "queued" | "running" | "done" | "failed";
	files: { url: string; mime: string }[];
	failureCode?: string;
	/** Short and readable, for the canvas. */
	message?: string;
	/** Worth starting again once (a model error, a provider rate limit). */
	retryable?: boolean;
}

/** Generation jobs (capabilities `generate.*` and `edit.*`). */
export interface DriverJobs {
	start(key: string, input: DriverJobInput): Promise<string>;
	poll(key: string, id: string): Promise<DriverJobPoll>;
	/** A presigned upload for an input file, which the runner PUTs from inside the box: the file never passes through the API. */
	prepareUpload(key: string, file: { name: string; mime: string; bytes: number }): Promise<{ fileId: string; uploadUrl: string; headers: Record<string, string> }>;
	completeUpload(key: string, fileId: string): Promise<void>;
	/** How often to look at a running job of this type. */
	pollEveryMs(type: IntegrationJobType): number;
}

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
	jobs?: DriverJobs;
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
