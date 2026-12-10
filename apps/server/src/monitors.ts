import type { FlowRunResult, StepResult } from "@yard/shared/contract";
import type { MethodResult, runnerMethods } from "@yard/shared/protocol";
import type { z } from "zod";
import type { BoxDriver, BoxSpec } from "./box/driver.ts";
import { boxToolFile } from "./box/context.ts";
import { redact, unredact } from "./log.ts";
import { RpcError } from "./rpc.ts";

type Methods = typeof runnerMethods;
type RunnerMethodParams<M extends keyof Methods> = z.output<Methods[M]["params"]>;
type RunnerMethodResult<M extends keyof Methods> = MethodResult<Methods, M>;

/** Secrets of calls in flight, counted: two runs sharing a secret must not unmask it when the first ends. */
const inFlight = new Map<string, number>();
function hold(values: string[]): () => void {
	for (const v of values) {
		inFlight.set(v, (inFlight.get(v) ?? 0) + 1);
		redact(v);
	}
	return () => {
		for (const v of values) {
			const n = (inFlight.get(v) ?? 1) - 1;
			if (n > 0) inFlight.set(v, n);
			else {
				inFlight.delete(v);
				unredact(v);
			}
		}
	};
}

/**
 * Monitor checks (docs/monitors.md). Flows and insight queries run **inside
 * the workspace's box** with the box's `yard-check` (docker/box/yard-check.ts),
 * never in this process: the target URLs and databases are the customer's.
 * The job, secrets included, goes to the tool on stdin and nowhere else; the
 * secret values are registered with the log's scrubber for the call's length.
 */

const MAX_OUTPUT = 16 * 1024 * 1024;

type Line =
	| { type: "step"; step: StepResult }
	| { type: "result"; result: unknown }
	| { type: "tables"; tables: unknown }
	| { type: "error"; message: string };

/**
 * Runs `yard-check <mode>` with `job` on stdin, handing each output line to `onLine` as it arrives. A box started
 * from an image built before `yard-check` existed does not have it: the runner then hands it the bundle inline
 * (`bun -e`), from its own embedded copy, until the box is started again from a current image.
 */
async function runCheck(driver: BoxDriver, spec: BoxSpec, mode: "flow" | "sql", job: unknown, timeoutMs: number, onLine: (line: Line) => void): Promise<number> {
	let heard = false;
	const listen = (line: Line) => {
		heard = true;
		onLine(line);
	};
	const first = await runOnce(driver, spec, ["bun", `${driver.toolsDir}/yard-check.js`, mode], job, timeoutMs, listen);
	if (heard || first.code === 0 || !/not found|no such file|cannot find/i.test(first.stderr)) return first.code;
	const bundled = boxToolFile("yard-check.js");
	if (!bundled) return first.code;
	return (await runOnce(driver, spec, ["bun", "-e", await Bun.file(bundled).text(), mode], job, timeoutMs, listen)).code;
}

async function runOnce(driver: BoxDriver, spec: BoxSpec, argv: string[], job: unknown, timeoutMs: number, onLine: (line: Line) => void): Promise<{ code: number; stderr: string }> {
	const handle = driver.exec(spec, argv, { stdin: JSON.stringify(job) });
	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		handle.kill();
	}, timeoutMs);
	const reader = handle.stdout.getReader();
	const decoder = new TextDecoder();
	let buffer = "";
	let size = 0;
	const stderr = new Response(handle.stderr).text();
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.length;
			if (size > MAX_OUTPUT) {
				handle.kill();
				throw new RpcError("monitor_output", "the check wrote more output than allowed");
			}
			buffer += decoder.decode(value, { stream: true });
			let nl: number;
			while ((nl = buffer.indexOf("\n")) !== -1) {
				const text = buffer.slice(0, nl);
				buffer = buffer.slice(nl + 1);
				if (!text.trim()) continue;
				try {
					onLine(JSON.parse(text) as Line);
				} catch {
					// not a protocol line (a stray print from a runtime warning): ignored
				}
			}
		}
		const code = await handle.exited;
		const errText = await stderr;
		if (timedOut) throw new RpcError("monitor_timeout", `the check ran longer than ${Math.round(timeoutMs / 1000)} s`);
		return { code, stderr: errText.slice(-2000) };
	} finally {
		clearTimeout(timer);
	}
}

export async function runMonitor(
	driver: BoxDriver,
	spec: BoxSpec,
	p: RunnerMethodParams<"monitor.run">,
	emitStep: (step: StepResult) => void,
): Promise<RunnerMethodResult<"monitor.run">> {
	const secrets = p.secretNames.map((name) => p.env[name]).filter((v): v is string => !!v);
	const release = hold(secrets);
	try {
		let result: FlowRunResult | null = null;
		let error: string | null = null;
		const job = { steps: p.steps, only: p.only, withPrevious: p.withPrevious, env: p.env, secretNames: p.secretNames, allowPrivate: p.allowPrivate, probeUrl: p.probeUrl };
		await runCheck(driver, spec, "flow", job, p.timeoutMs, (line) => {
			if (line.type === "step") emitStep(line.step);
			else if (line.type === "result") result = line.result as FlowRunResult;
			else if (line.type === "error") error = line.message;
		});
		if (result) return result;
		throw new RpcError("monitor_failed", error ?? "the check ended without a result (is the box image current?)");
	} finally {
		release();
	}
}

/**
 * A sealed insight URL must point where its label says (`display`, what people see in the app): otherwise whoever
 * stored it could show one database and query another. Throws `insight_display_mismatch`.
 */
export function checkInsightDisplay(url: string, display: { host: string; port: number | null; database: string }): void {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		throw new RpcError("insight_display_mismatch", "The stored connection URL is not a URL.");
	}
	const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
	const port = parsed.port ? Number(parsed.port) : null;
	const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
	if (host !== display.host.replace(/^\[|\]$/g, "").toLowerCase() || port !== display.port || database !== display.database) {
		throw new RpcError("insight_display_mismatch", "The stored connection URL does not point at the database this source shows. Enter the URL again.");
	}
}

export async function queryInsight(driver: BoxDriver, spec: BoxSpec, p: RunnerMethodParams<"insight.query"> & { url: string }): Promise<RunnerMethodResult<"insight.query">> {
	const release = hold([p.url, ...passwordOf(p.url)]);
	try {
		let out: RunnerMethodResult<"insight.query"> | null = null;
		let error: string | null = null;
		const job = { mode: p.mode, url: p.url, sslMode: p.sslMode, allowSelfSigned: p.allowSelfSigned, allowPrivate: p.allowPrivate, sql: p.sql, maxRows: p.maxRows, timeoutMs: p.timeoutMs };
		await runCheck(driver, spec, "sql", job, p.timeoutMs + 15_000, (line) => {
			if (line.type === "result") out = { result: line.result as never };
			else if (line.type === "tables") out = { tables: line.tables as never };
			else if (line.type === "error") error = line.message;
		});
		if (out) return out;
		throw new RpcError("insight_failed", error ?? "the query ended without a result");
	} finally {
		release();
	}
}

function passwordOf(url: string): string[] {
	try {
		const password = decodeURIComponent(new URL(url).password);
		return password ? [password] : [];
	} catch {
		return [];
	}
}
