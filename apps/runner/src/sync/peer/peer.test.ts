import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compareVectors, conflictCopyPath, mergeVectors, type WorkspaceAccount } from "@yard/shared/protocol";
import type { StreamContext } from "../../rpc.ts";
import { decide } from "./diff.ts";
import { type PeerDeps, PeerSync } from "./index.ts";

let base: string;

interface Machine {
	id: string;
	name: string;
	account: WorkspaceAccount;
	peer: PeerSync;
	conflicts: { path: string; source: string }[];
	events: string[];
}

function machine(id: string): Machine {
	const home = join(base, id, "home");
	mkdirSync(join(home, "notes"), { recursive: true });
	const account = { workspaceId: "ws_peertest", orgId: "org", user: "u", group: "g", uid: process.getuid?.() ?? 0, gid: process.getgid?.() ?? 0, home } as WorkspaceAccount;
	const m: Machine = { id, name: `${id} laptop`, account, peer: null as unknown as PeerSync, conflicts: [], events: [] };
	const deps: PeerDeps = {
		stateDir: join(base, id, "state"),
		trackedDirs: () => ["notes"],
		owner: () => ({ uid: account.uid, gid: account.gid, apply: false }) as never,
		chown: () => {},
		conflicts: { create: async (input) => (m.conflicts.push({ path: input.path, source: input.source }), {}) as never },
		changed: () => {},
		emitChanged: () => {},
		freshMs: 0,
		emitConflict: (_ws, path, conflictPath) => m.events.push(`${path} -> ${conflictPath}`),
	};
	m.peer = new PeerSync(deps);
	return m;
}

/** One round as the API runs it: manifest of `from`, offer to `to`, each wanted file streamed and applied. */
async function round(from: Machine, to: Machine) {
	const page = await from.peer.manifest(from.account, from.id, undefined, 2000);
	const offer = await to.peer.offer(to.account, to.id, { machineId: from.id, name: from.name }, page.entries);
	const outcomes: string[] = [];
	for (const path of offer.want) {
		const entry = page.entries.find((e) => e.path === path)!;
		const data = readFileSync(join(from.account.home, path));
		const receipt = Math.random().toString(16).slice(2).padEnd(32, "0").slice(0, 32);
		await send(to, receipt, data);
		const result = await to.peer.apply(to.account, to.id, { machineId: from.id, name: from.name }, entry, receipt);
		outcomes.push(result.outcome);
	}
	return { ...offer, outcomes };
}

function send(to: Machine, receipt: string, data: Buffer): Promise<void> {
	let onData: (c: unknown) => void = () => {};
	return new Promise((resolve, reject) => {
		const stream: StreamContext = {
			sid: "s",
			write: (c) => {
				const chunk = c as { type: string; error?: string };
				if (chunk.type === "end") resolve();
				if (chunk.type === "error") reject(new Error(chunk.error));
			},
			end: (code, error) => (code ? reject(new Error(error)) : resolve()),
			onData: (l) => (onData = l),
			onEnd: () => {},
		};
		to.peer.receive(to.account, receipt, data.length, stream);
		onData({ type: "data", data: data.toString("base64") });
		onData({ type: "end", bytes: data.length });
	});
}

const put = (m: Machine, rel: string, text: string, mtime?: number) => {
	writeFileSync(join(m.account.home, rel), text);
	if (mtime) utimesSync(join(m.account.home, rel), mtime, mtime);
};
const read = (m: Machine, rel: string) => readFileSync(join(m.account.home, rel), "utf8");

beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "yard-peer-"));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe("version vectors", () => {
	it("orders copies", () => {
		expect(compareVectors({ a: 1 }, { a: 1 })).toBe("equal");
		expect(compareVectors({ a: 2 }, { a: 1 })).toBe("after");
		expect(compareVectors({ a: 1 }, { a: 1, b: 1 })).toBe("before");
		expect(compareVectors({ a: 2 }, { a: 1, b: 1 })).toBe("concurrent");
		expect(mergeVectors({ a: 2 }, { a: 1, b: 3 })).toEqual({ a: 2, b: 3 });
	});
	it("names conflict copies beside the file", () => {
		expect(conflictCopyPath("notes/plan.md", "laptop")).toBe("notes/plan (conflict from laptop).md");
		expect(conflictCopyPath("Makefile", "a/b")).toBe("Makefile (conflict from a-b)");
	});
	it("decides by the vectors", () => {
		const e = (vv: Record<string, number>, sha = "a".repeat(64), deleted?: true) => ({ path: "x", size: 1, mtimeMs: 1, sha256: deleted ? "" : sha, vv, ...(deleted ? { deleted } : {}) });
		expect(decide(undefined, e({ a: 1 }), "b")).toEqual({ action: "want", conflict: false });
		expect(decide(e({ a: 1 }), e({ a: 1 }), "b").action).toBe("stale");
		expect(decide(e({ a: 1 }), e({ a: 2 }, "c".repeat(64)), "b")).toEqual({ action: "want", conflict: false });
		expect(decide(e({ a: 1 }), e({ a: 2 }, "", true), "b").action).toBe("delete");
		expect(decide(e({ a: 1, b: 1 }), e({ a: 2 }, "c".repeat(64)), "b")).toEqual({ action: "want", conflict: true });
		expect(decide(e({ a: 1, b: 1 }), e({ a: 2 }, "", true), "b").action).toBe("keep");
		expect(decide(e({ a: 1, b: 1 }), e({ a: 2 }), "b").action).toBe("same");
	});
});

describe("peer sync", () => {
	it("copies new files, changes and deletes from one machine to the other", async () => {
		const a = machine("ma");
		const b = machine("mb");
		put(a, "notes/plan.md", "v1");
		expect((await round(a, b)).outcomes).toEqual(["applied"]);
		expect(read(b, "notes/plan.md")).toBe("v1");
		// Nothing new: nothing wanted, either way.
		expect((await round(a, b)).want).toEqual([]);
		expect((await round(b, a)).want).toEqual([]);

		put(a, "notes/plan.md", "v2 longer", Date.now() / 1000 + 5);
		expect((await round(a, b)).outcomes).toEqual(["applied"]);
		expect(read(b, "notes/plan.md")).toBe("v2 longer");

		rmSync(join(a.account.home, "notes/plan.md"));
		put(a, "notes/keep.md", "k");
		const gone = await round(a, b);
		expect(gone.deleted).toBe(1);
		expect(existsSync(join(b.account.home, "notes/plan.md"))).toBe(false);
		expect(read(b, "notes/keep.md")).toBe("k");
	});

	it("keeps both sides of a file changed on both machines apart", async () => {
		const a = machine("ma");
		const b = machine("mb");
		put(a, "notes/plan.md", "base");
		await round(a, b);
		put(a, "notes/plan.md", "from a!", Date.now() / 1000 + 5);
		put(b, "notes/plan.md", "from b!!", Date.now() / 1000 + 5);
		const result = await round(a, b);
		expect(result.conflicts).toBe(1);
		expect(result.outcomes).toEqual(["conflict"]);
		expect(read(b, "notes/plan.md")).toBe("from b!!");
		expect(read(b, "notes/plan (conflict from ma laptop).md")).toBe("from a!");
		expect(b.conflicts).toEqual([{ path: "notes/plan.md", source: "sync" }]);
		expect(b.events).toEqual(["notes/plan.md -> notes/plan (conflict from ma laptop).md"]);
		// Back the other way, b's copy wins at the path and a gets the conflict copy too: both machines agree.
		await round(b, a);
		expect(read(a, "notes/plan.md")).toBe("from b!!");
		expect(read(a, "notes/plan (conflict from ma laptop).md")).toBe("from a!");
		expect((await round(a, b)).want).toEqual([]);
	});

	it("refuses paths outside the synced directories and a file whose hash does not match", async () => {
		const a = machine("ma");
		const b = machine("mb");
		const sha = "0".repeat(64);
		const offer = await b.peer.offer(b.account, b.id, { machineId: "ma", name: "ma" }, [
			{ path: ".git/config", size: 1, sha256: sha, mtimeMs: 1, vv: { ma: 1 } },
			{ path: ".yard/runtime/x", size: 1, sha256: sha, mtimeMs: 1, vv: { ma: 1 } },
			{ path: "notes/ok.md", size: 1, sha256: sha, mtimeMs: 1, vv: { ma: 1 } },
		]);
		expect(offer.want).toEqual(["notes/ok.md"]);
		const receipt = "f".repeat(32);
		await send(b, receipt, Buffer.from("x"));
		await expect(b.peer.apply(b.account, b.id, { machineId: "ma", name: "ma" }, { path: "notes/ok.md", size: 1, sha256: sha, mtimeMs: 1, vv: { ma: 1 } }, receipt)).rejects.toThrow();
		expect(existsSync(join(b.account.home, "notes/ok.md"))).toBe(false);
		void a;
	});
});
