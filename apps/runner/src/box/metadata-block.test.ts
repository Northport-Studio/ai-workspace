import { describe, expect, test } from "bun:test";
import type { HostExec } from "../exec.ts";
import { blockMetadata } from "./metadata-block.ts";

describe("the metadata block", () => {
	test("adds a DOCKER-USER rule per address family for box bridges, once", async () => {
		const rules = new Set<string>();
		const calls: string[] = [];
		const exec: HostExec = async (argv) => {
			calls.push(argv.join(" "));
			const key = [argv[0], ...argv.slice(4)].join(" ");
			if (argv[3] === "-C") return { code: rules.has(key) ? 0 : 1, stdout: "", stderr: "" };
			rules.add(key);
			return { code: 0, stdout: "", stderr: "" };
		};
		expect(await blockMetadata(exec)).toBe(true);
		expect([...rules]).toEqual(["iptables DOCKER-USER -i yardb+ -d 169.254.169.254/32 -j DROP", "ip6tables DOCKER-USER -i yardb+ -d fd00:ec2::254/128 -j DROP"]);
		const inserted = calls.filter((c) => c.includes(" -I ")).length;
		expect(await blockMetadata(exec)).toBe(true);
		expect(calls.filter((c) => c.includes(" -I ")).length).toBe(inserted);
	});

	test("without iptables it says so and does not throw", async () => {
		const exec: HostExec = async () => ({ code: 127, stdout: "", stderr: "iptables: not found" });
		expect(await blockMetadata(exec)).toBe(false);
	});
});
