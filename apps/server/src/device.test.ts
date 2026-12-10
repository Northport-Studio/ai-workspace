import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { machineIdHash, parseIoreg, parseRegQuery } from "./device.ts";

const fixture = (name: string) => readFileSync(join(import.meta.dir, "__fixtures__", "device", name), "utf8");

describe("machine ids", () => {
	// Written from Apple's and Microsoft's documented output, not captured: see docs/roadmap.md → Needs a manual check (135).
	test("macOS IOPlatformUUID and Windows MachineGuid are read from their tools' output", () => {
		expect(parseIoreg(fixture("ioreg.txt"))).toBe("4D7C5A9E-2B1F-5C3A-9E8D-7F6A5B4C3D2E");
		expect(parseRegQuery(fixture("reg-query.txt"))).toBe("8f3c2a1b-6d4e-4f5a-9b8c-7e6d5c4b3a29");
		expect(parseIoreg("nothing here")).toBeNull();
	});

	test("only a hash of key and id leaves the machine, and another machine with the same key hashes differently", () => {
		const a = machineIdHash("key", "machine-a");
		expect(a).toMatch(/^[0-9a-f]{64}$/);
		expect(a).not.toContain("machine-a");
		expect(machineIdHash("key", "machine-b")).not.toBe(a);
		expect(machineIdHash("key", null)).not.toBe(a);
	});
});
