// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { components } from "@yard/shared/client";
import { computerRows } from "./computers.ts";

type Runner = components["schemas"]["Runner"];
type WorkspaceRunners = components["schemas"]["WorkspaceRunners"];

const hosting = { enabled: false, domain: null, domainStatus: null, publicSubdomains: false, edge: false, acceptsWorkspaces: true };
const runner = (over: Partial<Runner>): Runner =>
	({ id: "r", name: "box", kind: "org", online: true, capabilities: null, version: "0.60.0", lastSeenAt: null, workspaceCount: 0, createdAt: "2026-12-01T00:00:00Z", setupPending: false, owner: null, mine: false, othersCanEdit: false, agentConcurrency: null, updatePending: false, hosting, token: null, promotion: null, ...over }) as Runner;
const caps = (over: Record<string, unknown>) => ({ os: "linux", arch: "x64", hostname: "h", cpus: 16, memBytes: 64 * 2 ** 30, docker: "27", gpu: [], display: false, driver: "docker", posixMode: "numeric", ...over });
const remote = (id: string) => ({ id, name: id, kind: "org" as const, online: true, state: "confirmed" as const, missing: [], fix: null, confirmedAt: null, platform: "", outdated: false, allowed: "workspace" as const, spec: "" });

describe("computer rows", () => {
	test("say whose a computer is, what it offers, what it may do and who may use it", () => {
		const here = { home: remote("home"), allowed: [{ runner: remote("pc"), containerId: null, containerTitle: null, source: "settings", addedBy: null, createdAt: "" }], candidates: [], canEdit: true } as unknown as WorkspaceRunners;
		const rows = computerRows(
			[
				runner({ id: "pc", name: "windows-pc", online: false, capabilities: caps({ os: "win32", driver: "process", display: true, docker: null, gpu: ["NVIDIA GeForce RTX 4070"] }) as never }),
				runner({ id: "home", name: "northport-01", capabilities: caps({ kvm: { gid: 108 } }) as never, workspaceCount: 3, hosting: { ...hosting, enabled: true } }),
				runner({ id: "lap", name: "mia-laptop", kind: "personal", mine: true, owner: { id: "u", name: "Mia Chen" } }),
			],
			here,
			{ admin: false },
		);
		expect(rows.map((r) => r.id)).toEqual(["home", "lap", "pc"]);
		expect(rows[0]).toMatchObject({ owner: "The organization's", home: true, extras: ["KVM", "Docker"], may: ["Workspaces", "Hosting"], who: "Everyone in the organization", workspaces: 3, manages: false });
		expect(rows[1]).toMatchObject({ owner: "Yours", who: "Only you", manages: true, spec: "Waiting for its first connection" });
		expect(rows[2]).toMatchObject({ extras: ["Screen"], may: ["Workspaces", "Remote work from this workspace"] });
		expect(rows[2]!.spec).toStartWith("Windows · 16 CPU · 64 GB · RTX 4070");
	});

	test("never call a computer a runner", () => {
		const rows = computerRows([runner({ kind: "official", name: "yard-eu-1" })], null, { admin: true });
		expect(JSON.stringify(rows).toLowerCase()).not.toContain("runner");
		expect(rows[0]).toMatchObject({ owner: "By Yard", who: "Every organization", manages: false });
	});
});
