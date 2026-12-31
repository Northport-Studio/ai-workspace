// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Runner } from "#lib/state/runners.svelte.ts";
import { concurrencyOptions, hostingScopeOf, hostingSummary, MachineRunSystem, rotatedNote, tokenSummary } from "./machine-run.svelte.ts";

const hosting = (over: Partial<Runner["hosting"]> = {}) => ({ enabled: true, domain: "apps.example.dev", domainStatus: "verified", publicSubdomains: false, acceptsWorkspaces: true, ...over }) as Runner["hosting"];

describe("machine run settings", () => {
	test("Agents at once offers the machine's own, the usual numbers and a custom one in order", () => {
		const opts = concurrencyOptions(5);
		expect(opts[0]?.value).toBe("");
		expect(opts[0]?.label).toStartWith("The machine's own (");
		expect(opts.map((o) => o.value)).toContain("5");
		const numbers = opts.slice(1).map((o) => Number(o.value));
		expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
		expect(opts[1]?.label).toBe("1 agent");
	});

	test("the hosting row says off, the domain and its state, and the extras", () => {
		expect(hostingSummary(hosting({ enabled: false }))).toStartWith("Off");
		expect(hostingSummary(hosting())).toBe("apps.example.dev (verified)");
		expect(hostingSummary(hosting({ domainStatus: "pending", publicSubdomains: true, acceptsWorkspaces: false }))).toBe("apps.example.dev (waiting for its DNS record) · free subdomains · hosting only");
		expect(hostingSummary(hosting({ domain: null }))).toBe("No domain of its own");
	});

	test("the token row and the note after rotating", () => {
		expect(tokenSummary(null, () => "")).toBe("Not rotated since the machine joined");
		expect(tokenSummary({ rotatedAt: "x", rotatedBy: { name: "Sam" } } as Runner["token"], () => "2 days ago")).toBe("Rotated 2 days ago by Sam");
		expect(rotatedNote({ delivered: true, fromEnv: false })).toContain("nothing to do");
		expect(rotatedNote({ delivered: true, fromEnv: true })).toContain("RUNNER_TOKEN");
		expect(rotatedNote({ delivered: false, fromEnv: false })).toContain("Run the command");
	});

	test("hosting of a personal machine goes through /me, an org one through the org", () => {
		expect(hostingScopeOf({ id: "r1", kind: "personal" } as Runner, "o1")).toEqual({ kind: "me", id: "r1" });
		expect(hostingScopeOf({ id: "r2", kind: "org" } as Runner, "o1")).toEqual({ kind: "org", org: "o1", id: "r2" });
	});

	test("run settings show only for machines the caller manages, and the direct field tracks what is typed", () => {
		const run = new MachineRunSystem(() => "o1");
		const r = { id: "r1", name: "studio", kind: "org", direct: { url: "https://studio.example.dev", status: "ok" } } as unknown as Runner;
		run.runners.runners = [r];
		expect(run.runnerOf({ id: "r1", canManage: true, scope: "org" } as never)?.id).toBe("r1");
		expect(run.runnerOf({ id: "r1", canManage: false, scope: "org" } as never)).toBeNull();
		expect(run.runnerOf({ id: "r1", canManage: true, scope: "official" } as never)).toBeNull();
		expect(run.directValue(r)).toBe("https://studio.example.dev");
		expect(run.directDirty(r)).toBe(false);
		run.typeDirect(r, "https://other.example.dev");
		expect(run.directDirty(r)).toBe(true);
		run.askRotate(r);
		expect(run.confirming).toBe("r1");
		run.cancelRotate();
		expect(run.confirming).toBeNull();
	});
});
