import { describe, expect, test } from "bun:test";
import { unzipEntry, zip } from "./archive.ts";

describe("unzipEntry", () => {
	test("reads back what zip wrote, by name", () => {
		const exe = crypto.getRandomValues(new Uint8Array(200_000));
		const archive = zip([
			{ name: "yard.exe", data: exe, mode: 0o755 },
			{ name: "README.txt", data: new TextEncoder().encode("hello") },
		]);
		expect(unzipEntry(archive, "yard.exe")).toEqual(exe);
		expect(new TextDecoder().decode(unzipEntry(archive, "README.txt")!)).toBe("hello");
		expect(unzipEntry(archive, "missing")).toBeNull();
	});

	test("refuses what is not a zip", () => {
		expect(() => unzipEntry(new Uint8Array(64), "yard.exe")).toThrow("not a zip");
	});
});
