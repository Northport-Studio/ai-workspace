import { describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pingHeartbeat } from "./heartbeat.ts";
import { serviceExtraEnv } from "./service.ts";
import { runHousekeeping } from "./trash.ts";

const URL = "https://api.example.com/v1/ping/tok_3f9a1c7b2d";

/** A `fetch` that records its calls and answers with `answer` (a status, or an error to reject with). */
function recorder(answer: number | Error = 200) {
	const calls: { url: string; method?: string }[] = [];
	const fake = (async (input: string | URL | Request, init?: RequestInit) => {
		calls.push({ url: String(input), method: init?.method });
		if (answer instanceof Error) throw answer;
		return new Response(null, { status: answer });
	}) as unknown as typeof fetch;
	return { calls, fetch: fake };
}

/** Everything the runner logged while `run` ran, one string per line. */
async function logged(run: () => Promise<void>): Promise<string[]> {
	const out = spyOn(console, "log").mockImplementation(() => {});
	const err = spyOn(console, "error").mockImplementation(() => {});
	try {
		await run();
		return [...out.mock.calls, ...err.mock.calls].map((args) => String(args[0]));
	} finally {
		out.mockRestore();
		err.mockRestore();
	}
}

describe("heartbeat ping", () => {
	test("a run that returned posts to the URL, one that threw to <url>/fail", async () => {
		const r = recorder();
		await pingHeartbeat(URL, "success", r);
		await pingHeartbeat(URL, "fail", r);
		expect(r.calls).toEqual([
			{ url: URL, method: "POST" },
			{ url: `${URL}/fail`, method: "POST" },
		]);
	});

	test("a trailing slash on the URL is dropped", async () => {
		const r = recorder();
		await pingHeartbeat(`${URL}/`, "success", r);
		await pingHeartbeat(`${URL}/`, "fail", r);
		expect(r.calls.map((c) => c.url)).toEqual([URL, `${URL}/fail`]);
	});

	test("no URL means no request", async () => {
		const r = recorder();
		for (const url of [null, undefined, ""]) await pingHeartbeat(url, "success", r);
		expect(r.calls).toEqual([]);
	});

	test("a ping that is refused, times out or answers 500 is one warning without the URL, never a throw", async () => {
		const refused = Object.assign(new Error(`Unable to connect to ${URL}`), { code: "ConnectionRefused" });
		const hanging = ((_input: unknown, init?: RequestInit) =>
			new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)))) as unknown as typeof fetch;
		for (const options of [recorder(refused), recorder(500), { fetch: hanging, timeoutMs: 20 }]) {
			const lines = await logged(() => pingHeartbeat(URL, "success", options));
			expect(lines).toHaveLength(1);
			expect(JSON.parse(lines[0]!)).toMatchObject({ level: "warn", tag: "heartbeat_failed", outcome: "success" });
			expect(lines[0]).not.toContain("tok_3f9a1c7b2d");
			expect(lines[0]).not.toContain("api.example.com");
		}
	});
});

describe("housekeeping run", () => {
	const dirs = () => {
		const root = mkdtempSync(join(tmpdir(), "yard-housekeeping-"));
		mkdirSync(join(root, "trash"));
		mkdirSync(join(root, "archive"));
		return { root, trash: join(root, "trash"), archive: join(root, "archive") };
	};
	const config = (housekeepingPingUrl: string | null) => ({ trashHours: 24, archiveDays: 30, housekeepingPingUrl });

	test("a run that returns pings the URL once; without a URL nothing is requested", async () => {
		const r = recorder();
		await runHousekeeping(dirs(), config(URL), r);
		expect(r.calls).toEqual([{ url: URL, method: "POST" }]);
		const none = recorder();
		await runHousekeeping(dirs(), config(null), none);
		expect(none.calls).toEqual([]);
	});

	test("a run that throws is logged as housekeeping_failed, pings <url>/fail once and does not throw", async () => {
		// `trash` is a file: listing it throws.
		const root = mkdtempSync(join(tmpdir(), "yard-housekeeping-"));
		writeFileSync(join(root, "trash"), "x");
		const broken = { trash: join(root, "trash"), archive: join(root, "archive") };
		const r = recorder();
		let pending: Promise<void> | undefined;
		const lines = await logged(async () => {
			// The sweep and its catch are synchronous: the timer's callback never sees the error.
			expect(() => (pending = runHousekeeping(broken, config(URL), r))).not.toThrow();
			await pending;
		});
		expect(r.calls).toEqual([{ url: `${URL}/fail`, method: "POST" }]);
		expect(lines.map((line) => JSON.parse(line).tag)).toEqual(["housekeeping_failed"]);
		// Without a URL the failure is still caught and logged, with no request.
		const none = recorder();
		expect(await logged(() => runHousekeeping(broken, config(null), none))).toHaveLength(1);
		expect(none.calls).toEqual([]);
	});

	test("a failing ping leaves the run as it was", async () => {
		const r = recorder(new Error("refused"));
		const lines = await logged(() => runHousekeeping(dirs(), config(URL), r));
		expect(lines.map((line) => JSON.parse(line).tag)).toEqual(["heartbeat_failed"]);
	});
});

test("yard runner up carries the ping URL into the service", () => {
	expect(serviceExtraEnv({ RUNNER_HOUSEKEEPING_PING_URL: URL, RUNNER_TRASH_HOURS: "48", RUNNER_TOKEN: "yrn_x", RUNNER_ARCHIVE_DAYS: "" })).toEqual({
		RUNNER_HOUSEKEEPING_PING_URL: URL,
		RUNNER_TRASH_HOURS: "48",
	});
});
