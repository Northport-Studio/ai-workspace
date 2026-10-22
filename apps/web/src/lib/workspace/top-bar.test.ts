// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { notificationRow, orgRunnerPill, presenceWhere, runnerChip, runnerOther, whereOf } from "./top-bar.ts";

const NOW = Date.parse("2026-10-13T10:46:00Z");
const runner = { name: "debian-runner-hel-1", online: true, lastSeenAt: "2026-10-13T10:42:00Z" };

describe("presenceWhere", () => {
	test("a canvas goes to the doc or canvas that was open, a project to its page", () => {
		expect(presenceWhere("canvas", "/n/w/ai", "/n/w/ai?sheet=s1")).toEqual({ where: "On a canvas", href: "/n/w/ai?sheet=s1" });
		expect(presenceWhere("files", "/n/w/ai", "/n/w/ai")).toEqual({ where: "In Files", href: "/n/w/ai/files" });
		expect(presenceWhere("rethinking-the-board", "/n/w/ai", "/n/w/ai")).toEqual({ where: "In project rethinking-the-board", href: "/n/w/ai/c/rethinking-the-board" });
	});
});

describe("runnerChip", () => {
	const base = { runner, ready: true, online: true, load: null, lastSyncedAt: "2026-10-13T10:40:00Z", storage: true, now: NOW };

	test("a healthy runner is a green pill: connected, how fast it replies, and how busy its machine is", () => {
		expect(runnerChip(base)).toEqual({ kind: "ok", name: "debian-runner-hel-1", since: "Connected", explanation: "", meters: [], facts: [] });
		const GB = 2 ** 30;
		const chip = runnerChip({ ...base, load: { level: "normal", reasons: [] }, rttMs: 12.4, host: { cpuPercent: 34.2, load1: 1, memUsedBytes: 41 * GB, memTotalBytes: 251 * GB, diskUsedBytes: 320 * GB, diskTotalBytes: 1000 * GB } })!;
		expect(chip.kind).toBe("ok");
		expect(chip.since).toBe("Connected · replies in 12 ms");
		expect(chip.meters!.map((m) => [m.label, m.value])).toEqual([
			["CPU", "34%"],
			["Memory", "41 of 251 GB"],
			["Disk", "320 of 1,000 GB"],
		]);
		expect(runnerChip({ ...base, ready: false })).toBeNull();
	});

	test("organisation pages: how many runners, and how many are away", () => {
		expect(orgRunnerPill([{ online: true }, { online: true }])).toMatchObject({ kind: "ok", name: "2 runners", since: "All online" });
		expect(orgRunnerPill([{ online: true }, { online: false }])).toMatchObject({ kind: "busy", word: "1 offline", since: "1 of 2 offline" });
		expect(orgRunnerPill([{ online: false }])).toMatchObject({ kind: "offline", name: "1 runner" });
		expect(runnerOther({ id: "r", name: "fra-gpu", online: true, workspaceCount: 1, capabilities: { gpu: ["A100"] } })).toMatchObject({ detail: "GPU · 1 workspace" });
		expect(runnerOther({ id: "r", name: "hel-2", online: true, workspaceCount: 0, capabilities: null })).toMatchObject({ detail: "Idle" });
	});

	test("offline: how long, read-only, and the stored copy", () => {
		const chip = runnerChip({ ...base, online: false })!;
		expect(chip.kind).toBe("offline");
		expect(chip.detail).toBe("4 min");
		expect(chip.since).toContain("4m ago");
		expect(chip.explanation).toContain("read-only");
		expect(chip.facts.find((f) => f.label === "Storage")?.value).toBe("Synced 6m ago");
		expect(runnerChip({ ...base, online: false, storage: false })!.facts.find((f) => f.label === "Storage")?.value).toBe("None connected");
	});

	test("lagging: read-only, why, and how long; offline wins over it", () => {
		const chip = runnerChip({ ...base, lag: { reason: "no-reply", sinceReplyMs: 18_400 } })!;
		expect(chip.kind).toBe("lagging");
		expect(chip.detail).toBe("no reply for 18 s");
		expect(chip.explanation).toContain("read-only");
		expect(runnerChip({ ...base, lag: { reason: "reconnecting", sinceReplyMs: 3_000 } })!.detail).toBe("reconnecting");
		expect(runnerChip({ ...base, online: false, lag: { reason: "no-reply", sinceReplyMs: 18_400 } })!.kind).toBe("offline");
		expect(runnerChip({ ...base, lag: { reason: "runner-quiet", sinceReplyMs: 1_000 }, load: { level: "high", reasons: ["cpu"] } })!.kind).toBe("lagging");
	});

	test("busy: what is high", () => {
		const chip = runnerChip({ ...base, load: { level: "high", reasons: ["cpu", "memory"] } })!;
		expect(chip.kind).toBe("busy");
		expect(chip.detail).toBe("CPU +1");
		expect(chip.explanation).toStartWith("CPU, memory are over 90%");
	});

	test("nothing before the workspace is ready", () => {
		expect(runnerChip({ ...base, ready: false, online: false })).toBeNull();
	});
});

describe("notificationRow", () => {
	test("title, where from the link, the first line of the body, today or earlier", () => {
		const row = notificationRow({ id: "1", kind: "needs_input", title: "Needs your input", body: "Which tab?\nmore", href: "/n/w/ai/c/rethinking-the-board?chat=1", readAt: null, createdAt: new Date(NOW - 120_000).toISOString() }, NOW);
		expect(row).toMatchObject({ where: "rethinking-the-board", text: "Which tab?", unread: true, today: true, when: "2m ago" });
		expect(notificationRow({ id: "2", kind: "done", title: "Done", body: "", href: "/n/w/ai", readAt: "x", createdAt: new Date(NOW - 3 * 86_400_000).toISOString() }, NOW)).toMatchObject({ where: "ai", text: undefined, unread: false, today: false });
	});

	test("a settled notification reads as handled and not unread", () => {
		const row = notificationRow({ id: "3", kind: "needs_input", title: "Needs your input", body: "", href: "/n/w/ai", readAt: "2026-10-13T10:00:00.000Z", settledAt: "2026-10-13T10:00:00.000Z", createdAt: new Date(NOW).toISOString() }, NOW);
		expect(row).toMatchObject({ unread: false, handled: true });
		expect(notificationRow({ id: "4", kind: "done", title: "Done", body: "", href: "/n/w/ai", readAt: null, settledAt: null, createdAt: new Date(NOW).toISOString() }, NOW).handled).toBe(false);
	});

	test("a link outside a workspace has no where", () => {
		expect(whereOf("/settings")).toBeUndefined();
	});
});
