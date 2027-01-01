import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MetaWriteFile } from "@yard/shared/protocol";
import { forgetLayoutVersion } from "../fs/layout.ts";
import { canonicalMeta, formatJsonl, MetaFormatError, parseJsonl } from "./format.ts";
import { MetaWriter } from "./writer.ts";

let base: string;
let home: string;
const BUNDLE = ".yard/items/SHED-1.item";

beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "yard-meta-"));
	home = join(base, "home");
	mkdirSync(join(home, ".yard"), { recursive: true });
	writeFileSync(join(home, ".yard/layout.json"), '{"v":2}\n');
	mkdirSync(join(home, BUNDLE), { recursive: true });
	forgetLayoutVersion(home);
});
afterEach(() => {
	forgetLayoutVersion(home);
	rmSync(base, { recursive: true, force: true });
});

const writer = () => new MetaWriter({ account: (id) => (id === "ws_1" ? { home, uid: 0, gid: 0 } : null), flushMs: 60_000 });
const read = (rel: string) => readFileSync(join(home, rel), "utf8");

/** A small seeded RNG (mulberry32): the same events every run. */
function rng(seed: number) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

describe("meta format", () => {
	it("writes JSON and JSONL canonically and refuses what is not", () => {
		expect(canonicalMeta("item.json", '{"a":1}')).toBe('{\n  "a": 1\n}\n');
		expect(canonicalMeta("chat.jsonl", '{"a":1}\n\n{"b":2}')).toBe('{"a":1}\n{"b":2}\n');
		expect(() => canonicalMeta("chat.jsonl", "{nope")).toThrow(MetaFormatError);
		expect(() => canonicalMeta("../x.json", "{}")).toThrow(MetaFormatError);
		expect(() => canonicalMeta("runs/../../x.json", "{}")).toThrow(MetaFormatError);
	});

	it("the protocol refuses paths that are not bundles or mirror files", () => {
		expect(MetaWriteFile.safeParse({ bundle: BUNDLE, file: "runs/rrn_1.json", data: "{}" }).success).toBe(true);
		for (const bundle of ["canvas", ".yard/items/../../x.item", "/abs/.yard/items/A-1.item", ".yard/items/A-1", ".yard/runtime/x.item"]) expect(MetaWriteFile.safeParse({ bundle, file: "item.json", data: "{}" }).success).toBe(false);
		for (const file of ["../item.json", "runs/a/b.json", "other.json", "runs/.json"]) expect(MetaWriteFile.safeParse({ bundle: BUNDLE, file, data: "{}" }).success).toBe(false);
	});
});

describe("meta writer", () => {
	it("materializes a newly indexed item through the jail and keeps later spec edits", () => {
		const w = writer();
		const bundle = ".yard/items/SHED-99.item";
		const files = [{ bundle, file: "item.json", data: JSON.stringify({ schema: "yard/item@1", id: "itm_new", instructions: "Start here", body: "Description", descriptionVersions: [{ version: 1, body: "Description" }] }) }];
		expect(w.writeNow("ws_1", files, { createItems: true }).written).toBe(1);
		expect(read(`${bundle}/spec.md`)).toBe("Start here");
		expect(read(`${bundle}/item.md`)).toBe("Description");
		writeFileSync(join(home, bundle, "spec.md"), "Edited by an agent");
		w.writeNow("ws_1", files, { createItems: true });
		expect(read(`${bundle}/spec.md`)).toBe("Edited by an agent");
		expect(JSON.parse(read(`${bundle}/.meta/item.json`)).descriptionVersions).toHaveLength(1);
		w.stop();
	});

	it("mirrors equal the events after 100 random changes (batched, last one wins)", () => {
		const random = rng(23);
		const w = writer();
		const chat: unknown[] = [];
		const comments: unknown[] = [];
		const runs = new Map<string, unknown>();
		let item: unknown = { schema: "yard/item@1", key: "SHED", n: 1 };
		for (let i = 0; i < 100; i++) {
			const pick = Math.floor(random() * 4);
			if (pick === 0) chat.push({ id: `msg_${i}`, body: `hello ${i} ✓`, at: i });
			else if (pick === 1) comments.push({ id: `cmt_${i}`, body: `note\nline ${i}` });
			else if (pick === 2) runs.set(`rrn_${Math.floor(random() * 5)}`, { state: random() > 0.5 ? "passed" : "failed", step: i });
			else item = { schema: "yard/item@1", key: "SHED", n: 1, title: `t${i}` };
			const files = [
				{ bundle: BUNDLE, file: "item.json", data: JSON.stringify(item) },
				{ bundle: BUNDLE, file: "chat.jsonl", data: formatJsonl(chat) },
				{ bundle: BUNDLE, file: "comments.jsonl", data: formatJsonl(comments) },
				...[...runs].map(([id, run]) => ({ bundle: BUNDLE, file: `runs/${id}.json`, data: JSON.stringify(run) })),
			];
			w.enqueue("ws_1", files);
			if (random() < 0.2) w.flush();
		}
		w.flush();
		expect(JSON.parse(read(`${BUNDLE}/.meta/item.json`))).toEqual(item);
		expect(parseJsonl(read(`${BUNDLE}/.meta/chat.jsonl`))).toEqual(chat);
		expect(parseJsonl(read(`${BUNDLE}/.meta/comments.jsonl`))).toEqual(comments);
		for (const [id, run] of runs) expect(JSON.parse(read(`${BUNDLE}/.meta/runs/${id}.json`))).toEqual(run);
		w.stop();
	});

	it("skips a v1 home, a missing bundle, another workspace and bad text; overwrites edits", () => {
		const w = writer();
		expect(w.writeNow("ws_1", [{ bundle: ".yard/items/SHED-2.item", file: "item.json", data: "{}" }])).toEqual({ written: 0, skipped: 1 });
		expect(existsSync(join(home, ".yard/items/SHED-2.item"))).toBe(false);
		expect(w.writeNow("ws_2", [{ bundle: BUNDLE, file: "item.json", data: "{}" }])).toEqual({ written: 0, skipped: 1 });
		expect(w.writeNow("ws_1", [{ bundle: BUNDLE, file: "chat.jsonl", data: "{nope" }])).toEqual({ written: 0, skipped: 1 });
		expect(w.writeNow("ws_1", [{ bundle: BUNDLE, file: "item.json", data: '{"a":1}' }])).toEqual({ written: 1, skipped: 0 });
		writeFileSync(join(home, BUNDLE, ".meta/item.json"), '{"edited":true}');
		w.writeNow("ws_1", [{ bundle: BUNDLE, file: "item.json", data: '{"a":1}' }]);
		expect(JSON.parse(read(`${BUNDLE}/.meta/item.json`))).toEqual({ a: 1 });

		rmSync(join(home, ".yard/layout.json"));
		forgetLayoutVersion(home);
		expect(w.writeNow("ws_1", [{ bundle: BUNDLE, file: "state.json", data: "{}" }])).toEqual({ written: 0, skipped: 1 });
	});

	it("never writes through a bundle that is a link out of the home", () => {
		const outside = join(base, "outside");
		mkdirSync(outside);
		symlinkSync(outside, join(home, ".yard/items/SHED-3.item"));
		const w = writer();
		expect(w.writeNow("ws_1", [{ bundle: ".yard/items/SHED-3.item", file: "item.json", data: "{}" }]).written).toBe(0);
		expect(existsSync(join(outside, ".meta"))).toBe(false);
	});

	it("replace keeps only the runs named", () => {
		const w = writer();
		w.writeNow("ws_1", ["a", "b", "c"].map((id) => ({ bundle: BUNDLE, file: `runs/${id}.json`, data: "{}" })));
		w.writeNow("ws_1", [{ bundle: BUNDLE, file: "runs/b.json", data: '{"x":1}' }], { replace: true });
		expect(existsSync(join(home, BUNDLE, ".meta/runs/a.json"))).toBe(false);
		expect(existsSync(join(home, BUNDLE, ".meta/runs/c.json"))).toBe(false);
		expect(JSON.parse(read(`${BUNDLE}/.meta/runs/b.json`))).toEqual({ x: 1 });
	});
});
