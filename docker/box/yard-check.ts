#!/usr/bin/env bun
/**
 * Runs monitor checks inside a workspace's box (docs/monitors.md). The runner
 * calls it for `monitor.run` and `insight.query` with the job as JSON on
 * stdin; nothing is read from or written to disk. It is bundled from
 * `@yard/monitors` into `yard-check.js` (`bun run build:yard-check`), which
 * the box image carries as `/opt/yard/yard-check.js`.
 *
 *   yard-check flow   one JSON line per finished step ({"type":"step",…}), then {"type":"result",…}
 *   yard-check sql    one line: {"type":"result","result":…} or {"type":"tables","tables":…}
 *
 * Any failure ends with one {"type":"error","message":…} line and exit code 1.
 */
import { lookup } from "node:dns/promises";
import {
	boundedSelect,
	classifyAddress,
	INSIGHT_MAX_ROWS,
	INSIGHT_MAX_TIMEOUT_MS,
	maskSecrets,
	runFlow,
	testStep,
	validateSelectSql,
	type ExecStep,
	type ExecutionContext,
} from "../../packages/monitors/src/index.ts";

interface FlowJob {
	steps: ExecStep[];
	only?: number;
	withPrevious?: boolean;
	env: Record<string, string>;
	secretNames: string[];
	allowPrivate: boolean;
	probeUrl?: string;
}

interface SqlJob {
	mode: "introspect" | "query";
	url: string;
	sslMode: "disable" | "require" | "verify-full";
	allowSelfSigned: boolean;
	allowPrivate: boolean;
	sql?: string;
	maxRows?: number;
	timeoutMs?: number;
}

const write = (line: unknown) => process.stdout.write(`${JSON.stringify(line)}\n`);

async function readStdin(): Promise<string> {
	return await new Response(Bun.stdin.stream()).text();
}

function probe(url: string | undefined): (() => Promise<boolean>) | undefined {
	if (!url) return undefined;
	return async () => {
		try {
			await fetch(url, { method: "GET", signal: AbortSignal.timeout(5000) });
			return true;
		} catch {
			return false;
		}
	};
}

async function flow(job: FlowJob, secrets: string[]): Promise<void> {
	const policy = { allowPrivate: job.allowPrivate };
	const probeEgress = probe(job.probeUrl);
	if (job.only === undefined) {
		const result = await runFlow({ steps: job.steps }, job.env, {
			networkPolicy: policy,
			probeEgress,
			secrets,
			onStep: (step) => write({ type: "step", step }),
		});
		write({ type: "result", result });
		return;
	}
	// One step on its own; with `withPrevious`, the steps before it run first so references resolve.
	const started = Date.now();
	const target = job.steps[job.only];
	if (!target) throw new Error(`No step ${job.only}`);
	let previous: ExecutionContext = { steps: [], env: job.env, captures: {} };
	if (job.withPrevious && job.only > 0) {
		await runFlow({ steps: job.steps.slice(0, job.only) }, job.env, {
			networkPolicy: policy,
			probeEgress,
			onContext: (ctx) => (previous = ctx),
		});
	}
	const step = await testStep({ step: target, previousSteps: previous.steps, captures: previous.captures }, job.env, { networkPolicy: policy, probeEgress, secrets });
	write({ type: "step", step });
	const status = step.status === "passed" ? "passed" : step.failureSource === "runner" ? "inconclusive" : step.status === "timeout" ? "timeout" : "failed";
	write({ type: "result", result: { status, startedAt: new Date(started).toISOString(), durationMs: Date.now() - started, steps: [step] } });
}

/** The host a Postgres URL names, checked against the address policy: official runners never reach private networks. */
async function approvedHost(url: URL, allowPrivate: boolean): Promise<string> {
	const host = url.hostname.replace(/^\[|\]$/g, "");
	if (allowPrivate) return host;
	const literal = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":");
	const addresses = literal ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
	if (!addresses.length) throw new Error(`Blocked connection to ${host}: DNS returned no addresses`);
	for (const ip of addresses) {
		const cls = classifyAddress(ip);
		if (cls !== "public") throw new Error(`Blocked connection to ${host} (${cls} address ${ip}): sources on an official runner may not be on private networks`);
	}
	return addresses[0]!;
}

function tlsFor(job: SqlJob, servername: string): boolean | Record<string, unknown> {
	if (job.sslMode === "disable") return false;
	// `require` verifies the certificate too, unless the source allows self-signed ones (Internalize did not verify).
	return { rejectUnauthorized: !job.allowSelfSigned, servername };
}

const ROLLBACK = Symbol("rollback");

async function sql(job: SqlJob): Promise<void> {
	const url = new URL(job.url);
	if (!/^postgres(ql)?:$/.test(url.protocol)) throw new Error("Use a postgres:// URL");
	const host = await approvedHost(url, job.allowPrivate);
	url.searchParams.delete("sslmode");
	const client = new Bun.SQL({
		url: url.toString(),
		hostname: host,
		tls: tlsFor(job, url.hostname),
		max: 1,
		connectionTimeout: 10,
		idleTimeout: 1,
	} as ConstructorParameters<typeof Bun.SQL>[0]);
	try {
		if (job.mode === "introspect") {
			const columns = (await client.unsafe(
				`SELECT c.table_schema, c.table_name, c.column_name, c.data_type, c.is_nullable = 'YES' AS nullable
				   FROM information_schema.columns c
				   JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
				  WHERE c.table_schema NOT IN ('pg_catalog', 'information_schema')
				  ORDER BY c.table_schema, c.table_name, c.ordinal_position
				  LIMIT 5000`,
			)) as { table_schema: string; table_name: string; column_name: string; data_type: string; nullable: boolean }[];
			const tables = new Map<string, { schema: string; name: string; columns: { name: string; type: string; nullable: boolean }[] }>();
			for (const c of columns) {
				const key = `${c.table_schema}.${c.table_name}`;
				if (!tables.has(key)) tables.set(key, { schema: c.table_schema, name: c.table_name, columns: [] });
				tables.get(key)!.columns.push({ name: c.column_name, type: c.data_type, nullable: !!c.nullable });
			}
			write({ type: "tables", tables: [...tables.values()] });
			return;
		}
		const text = job.sql ?? "";
		validateSelectSql(text);
		const maxRows = Math.max(1, Math.min(INSIGHT_MAX_ROWS, Math.trunc(job.maxRows ?? INSIGHT_MAX_ROWS)));
		const timeoutMs = Math.max(1000, Math.min(INSIGHT_MAX_TIMEOUT_MS, Math.trunc(job.timeoutMs ?? INSIGHT_MAX_TIMEOUT_MS)));
		const started = Date.now();
		let rows: Record<string, unknown>[] = [];
		try {
			await client.begin("read only", async (tx) => {
				await tx.unsafe(`SET LOCAL statement_timeout = ${timeoutMs}`);
				rows = [...((await tx.unsafe(boundedSelect(text, maxRows))) as Record<string, unknown>[])];
				// Nothing is kept: a read-only transaction always rolls back.
				throw ROLLBACK;
			});
		} catch (err) {
			if (err !== ROLLBACK) throw err;
		}
		const columns = rows[0] ? Object.keys(rows[0]) : [];
		const plain = rows.slice(0, maxRows).map((row) => JSON.parse(JSON.stringify(row, (_k, v) => (typeof v === "bigint" ? Number(v) : v))) as Record<string, unknown>);
		write({ type: "result", result: { columns, rows: plain, truncated: rows.length > maxRows, durationMs: Date.now() - started } });
	} finally {
		await client.close({ timeout: 1 }).catch(() => {});
	}
}

// `bun yard-check.js flow` or, from a box built before it existed, `bun -e <bundle> flow` (the argument moves up one).
const mode = process.argv.slice(1).find((a) => a === "flow" || a === "sql");
let secrets: string[] = [];
try {
	const job = JSON.parse(await readStdin());
	if (mode === "flow") {
		secrets = (job as FlowJob).secretNames.map((name) => (job as FlowJob).env[name]).filter((v): v is string => typeof v === "string");
		await flow(job as FlowJob, secrets);
	} else if (mode === "sql") {
		secrets = [(job as SqlJob).url];
		await sql(job as SqlJob);
	} else {
		throw new Error("usage: yard-check flow|sql < job.json");
	}
} catch (err) {
	const message = err instanceof Error ? err.message : String(err);
	write({ type: "error", message: maskSecrets(message, secrets) });
	process.exit(1);
}
