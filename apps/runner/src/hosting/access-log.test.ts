import { afterAll, describe, expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AccessLogTail, accessLogConfig, instanceOfRouter, parseAccessLine } from "./access-log.ts";
import type { Docker, DockerRunOptions } from "./docker.ts";
import { VolumeMover } from "./volumes.ts";

const dir = mkdtempSync(join(tmpdir(), "yard-access-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const line = (o: Record<string, unknown>) => JSON.stringify({ RouterName: "yard-app-1-web@file", RequestMethod: "GET", RequestPath: "/", DownstreamStatus: 200, Duration: 12_000_000, ...o });

describe("proxy access log", () => {
	test("the config keeps only the named fields and no headers", () => {
		const c = accessLogConfig() as { format: string; fields: { defaultMode: string; headers: { defaultMode: string } } };
		expect(c.format).toBe("json");
		expect(c.fields.defaultMode).toBe("drop");
		expect(c.fields.headers.defaultMode).toBe("drop");
	});

	test("a line becomes method, path, status and time; the query is dropped", () => {
		expect(parseAccessLine(line({ RequestPath: "/login?token=secret" }))).toEqual({ router: "yard-app-1-web", text: "GET /login → 200 · 12 ms" });
		expect(parseAccessLine(line({ RouterName: "dashboard@internal" }))).toBeNull();
		expect(parseAccessLine("not json")).toBeNull();
	});

	test("the longest instance prefix owns the router", () => {
		expect(instanceOfRouter("yard-app-1-web", ["app", "app-1"])).toBe("app-1");
		expect(instanceOfRouter("yard-app-2-web", ["app_2"])).toBe("app_2");
		expect(instanceOfRouter("yard-other-web", ["app-1"])).toBeNull();
	});

	test("the tail reads only what is new and keeps a partial line for the next poll", () => {
		const file = join(dir, "access", "access.log");
		const got: [string, string][] = [];
		const tail = new AccessLogTail({ file, instances: () => ["app-1"], push: (id, text) => got.push([id, text]), pollMs: 60_000 });
		tail.start();
		appendFileSync(file, `${line({ RequestPath: "/a" })}\n${line({ RequestPath: "/b" }).slice(0, 20)}`);
		tail.poll();
		expect(got).toEqual([["app-1", "GET /a → 200 · 12 ms"]]);
		appendFileSync(file, `${line({ RequestPath: "/b" }).slice(20)}\n${line({ RouterName: "yard-zzz-web@file" })}\n`);
		tail.poll();
		expect(got.map((g) => g[1])).toEqual(["GET /a → 200 · 12 ms", "GET /b → 200 · 12 ms"]);
		// The file was emptied (by a restart of the proxy): reading starts again from the top.
		writeFileSync(file, `${line({ RequestPath: "/c", DownstreamStatus: 404 })}\n`);
		tail.poll();
		expect(got.at(-1)).toEqual(["app-1", "GET /c → 404 · 12 ms"]);
		tail.stop();
	});
});

describe("volume moves", () => {
	function fakeDocker() {
		const calls: string[][] = [];
		const docker: Docker = {
			async run(args: string[], _o?: DockerRunOptions) {
				calls.push(args);
				const out = args.find((a) => a.endsWith(":/out"));
				if (out) writeFileSync(join(out.slice(0, -":/out".length), "v.tgz"), "tgz-bytes");
				return { code: 0, stdout: "", stderr: "" };
			},
			stream: () => ({ stop() {}, done: Promise.resolve(0) }),
		};
		return { docker, calls };
	}

	test("export packs the volume read-only with no network and PUTs it", async () => {
		const { docker, calls } = fakeDocker();
		const puts: { url: string; size: number }[] = [];
		const fetcher = (async (url: string, init?: RequestInit) => {
			puts.push({ url, size: (init?.body as Blob).size });
			return new Response(null, { status: 200 });
		}) as unknown as typeof fetch;
		const r = await new VolumeMover({ docker, dir, fetcher }).export("yard-app-1-saves", "https://bucket/put");
		expect(r).toEqual({ ok: true, bytes: 9 });
		expect(puts).toEqual([{ url: "https://bucket/put", size: 9 }]);
		expect(calls[0]).toContain("none");
		expect(calls[0]).toContain("yard-app-1-saves:/v:ro");
	});

	test("import creates the volume and unpacks without owners; a bad name is refused", async () => {
		const { docker, calls } = fakeDocker();
		const fetcher = (async () => new Response("tgz-bytes")) as unknown as typeof fetch;
		const mover = new VolumeMover({ docker, dir, fetcher });
		expect(await mover.import("yard-app-1-saves", "https://bucket/get", true)).toEqual({ ok: true, bytes: 9 });
		expect(calls[0]).toEqual(["volume", "create", "yard-app-1-saves"]);
		expect(calls[1]?.at(-1)).toBe("find /v -mindepth 1 -delete && tar xzf /in/v.tgz -C /v --no-same-owner");
		await expect(mover.import("../etc", "https://bucket/get", false)).rejects.toThrow("not a volume name");
	});

	test("a failed upload says so", async () => {
		const { docker } = fakeDocker();
		const fetcher = (async () => new Response(null, { status: 403 })) as unknown as typeof fetch;
		await expect(new VolumeMover({ docker, dir, fetcher }).export("v1", "https://bucket/put")).rejects.toThrow("403");
	});
});
