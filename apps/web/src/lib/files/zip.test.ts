// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";

declare const Bun: { write(path: string, data: Uint8Array): Promise<number>; file(path: string): { text(): Promise<string> }; spawnSync(cmd: string[]): { exitCode: number | null; stderr: { toString(): string } } };
import { crc32, zipStore } from "./zip.ts";

describe("zipStore", () => {
	test("crc32 matches the known value", () => {
		expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
	});

	test("unzip reads it back", async () => {
		const enc = new TextEncoder();
		const zip = zipStore([
			{ name: "site/index.html", data: enc.encode("<h1>Hi</h1>") },
			{ name: "site/notes.txt", data: enc.encode("ünïcode") },
		]);
		const dir = `${process.env.TMPDIR ?? process.env.TEMP?.replaceAll("\\", "/") ?? "/tmp"}/zip-test-${Date.now()}`;
		await Bun.write(`${dir}/a.zip`, zip);
		const run = Bun.spawnSync(["unzip", "-o", "-q", `${dir}/a.zip`, "-d", `${dir}/out`]);
		if (run.exitCode === null || (run.exitCode !== 0 && run.stderr.toString().includes("not found"))) return; // no unzip here
		expect(run.exitCode).toBe(0);
		expect(await Bun.file(`${dir}/out/site/index.html`).text()).toBe("<h1>Hi</h1>");
		expect(await Bun.file(`${dir}/out/site/notes.txt`).text()).toBe("ünïcode");
	});
});
