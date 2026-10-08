import { RequestError } from "@yard/shared";
import type { IntegrationJobInput, IntegrationJobState, IntegrationJobType } from "@yard/shared/contract";
import type { z } from "zod";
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
	/** Tools agents get from this service, as its own MCP server named after its id (capability `agent.tools`). */
	tools?: IntegrationTool[];
}

/** A job as a tool answers with it: where it stands, and what it left on the canvas. */
export interface ToolJob {
	jobId: string;
	state: IntegrationJobState;
	files: string[];
	blockIds: string[];
	error: string | null;
}

/** What a tool's handler gets: who and where the call is for, and the job helpers (`jobs.ts`). */
export interface ToolContext {
	userId: string;
	orgId: string | null;
	workspaceId: string;
	/** The project whose box the agent runs in; null in the workspace's box. Results go on that canvas. */
	container: string | null;
	turnId: string | null;
	startJob(input: IntegrationJobInput): Promise<ToolJob>;
	/** Waits for a job of this workspace up to `ms`; it may still be running then. */
	waitJob(jobId: string, ms: number): Promise<ToolJob>;
}

/** What a tool answers. `next`: the same call is not finished; the bridge calls `next.tool` with `next.args` in a moment. */
export interface ToolResult {
	result: unknown;
	isError?: boolean;
	next?: { tool: string; args: Record<string, unknown> };
}

export interface IntegrationTool {
	name: string;
	description: string;
	args: z.ZodType<Record<string, unknown>>;
	/** Starts something that costs the key's owner (a generation): capped per turn. */
	costly?: boolean;
	run(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult>;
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

/** How long one tool call waits on a job before it answers "still running" (a box call must answer within 20 s). */
export const TOOL_WAIT_MS = 15_000;

/**
 * A tool's answer about a job: at once without `wait`; with it, once the job is done or failed, or after
 * `TOOL_WAIT_MS` with `next` set to the service's status tool, which the bridge then calls until it is.
 */
export async function answerJob(ctx: ToolContext, job: ToolJob, wait: boolean, statusTool: string): Promise<ToolResult> {
	const settled = (j: ToolJob) => j.state === "done" || j.state === "failed";
	const now = wait && !settled(job) ? await ctx.waitJob(job.jobId, TOOL_WAIT_MS) : job;
	if (now.state === "failed") return { result: now, isError: true };
	if (wait && !settled(now)) return { result: now, next: { tool: statusTool, args: { job_id: now.jobId, wait: true } } };
	return { result: now };
}
