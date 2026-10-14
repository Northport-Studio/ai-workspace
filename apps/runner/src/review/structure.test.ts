import { describe, expect, test } from "bun:test";
import { buildDigest } from "./digest.ts";
import { parseBunLock, parseGoSum, parsePackageLock, parseTomlPackages, readLockfile } from "./readers/lockfile.ts";
import { readSnapshot } from "./readers/drizzle-snapshot.ts";
import { fixtureSource } from "./testing.ts";

const digestOf = (base: Record<string, string>, head: Record<string, string>, unchanged: Record<string, string> = {}) => buildDigest(fixtureSource({ base, head, unchanged }));

const fn = (name: string, body = "  const total = items.reduce((n, item) => n + item.price * item.count, 0);\n  return total > limit ? limit : total;") => `export function ${name}(items: Item[], limit: number) {\n${body}\n}\n`;

describe("structure", () => {
	test("a comment-only edit and a whitespace-only edit are folded with their proof", async () => {
		const d = await digestOf({ "a.ts": fn("sum"), "b.ts": fn("cap") }, { "a.ts": fn("sum").replace("  return", "  // the cap wins\n  return"), "b.ts": fn("cap").replace("n + item.price", "n  +  item.price") });
		const a = d.changes.find((c) => c.id === "a.ts#function:sum")!;
		const b = d.changes.find((c) => c.id === "b.ts#function:cap")!;
		expect([a.group, a.kind, a.proof?.rule, a.proof?.holds]).toEqual(["folded", "Comment only", "Comment only", true]);
		expect([b.group, b.kind, b.proof?.holds]).toEqual(["folded", "Formatting", true]);
	});

	test("the same body under a new name is folded; a file renamed with the same hash is folded", async () => {
		const d = await digestOf({ "a.ts": fn("sum") }, { "a.ts": fn("orderSum") });
		const c = d.changes.find((x) => x.kind === "Renamed, unchanged")!;
		expect(c.group).toBe("folded");
		expect(c.proof?.rule).toBe("Same body");
		expect(c.hunks[0]!.lines.some((l) => l.kind === "rename")).toBe(true);

		const src = fixtureSource({ base: {}, head: {} });
		src.files = [{ path: "new/place.md", oldPath: "old/place.md", status: "R", additions: 0, deletions: 0, binary: false, before: "same\n", after: "same\n" }];
		const r = await buildDigest(src);
		expect([r.changes[0]!.group, r.changes[0]!.proof?.rule]).toEqual(["folded", "Same hash"]);
	});

	test("a function moved across crates shows only the lines that differ in the move", async () => {
		const body = "    let mut out = Vec::new();\n    for dist in dists {\n        if dist.is_editable() {\n            out.push(dist.name().to_string());\n        }\n    }\n    out\n";
		const moved = `pub fn editable_names(dists: &[Dist]) -> Vec<String> {\n${body}}\n`;
		const changed = moved.replace("dist.name().to_string()", "dist.name().as_ref().to_owned()");
		const d = await digestOf({ "crates/uv/src/a.rs": `use x;\n\n${moved}`, "crates/uv/src/b.rs": `use y;\n\n${moved.replace(/editable_names/g, "other_names")}` }, { "crates/uv-resolver/src/a.rs": `use x;\n\n${moved}`, "crates/uv-dist/src/b.rs": `use y;\n\n${changed.replace(/editable_names/g, "other_names")}` });
		const same = d.changes.find((c) => c.id === "crates/uv-resolver/src/a.rs#function:editable_names")!;
		expect([same.group, same.kind]).toEqual(["moved", "Moved"]);
		expect(same.paths).toEqual(["crates/uv-resolver/src/a.rs", "crates/uv/src/a.rs"]);
		const edited = d.changes.find((c) => c.id === "crates/uv-dist/src/b.rs#function:other_names")!;
		expect(edited.kind).toBe("Moved, 2 lines changed");
		const lines = edited.hunks[0]!.lines;
		expect(lines.filter((l) => l.kind === "add" || l.kind === "del")).toHaveLength(2);
		expect(lines.some((l) => l.kind === "collapsed" && l.text.includes("moved from crates/uv/src/b.rs, unchanged"))).toBe(true);
	});

	test("an identical edit in many files is one Same edit ×N; a near match is Similar, not identical, and not folded", async () => {
		const base: Record<string, string> = {};
		const head: Record<string, string> = {};
		for (let i = 0; i < 35; i++) {
			const rest = `\npub fn run_${i}() -> u32 {\n    ${i}\n}\n`;
			base[`crates/c${i}/src/lib.rs`] = `use uv_distribution_types::Dist;${rest}`;
			head[`crates/c${i}/src/lib.rs`] = `use uv_distribution_types::dist::Dist;${rest}`;
		}
		base["crates/odd/src/lib.rs"] = "use uv_distribution_types::Dist;\nuse uv_distribution_types::Name;\n";
		head["crates/odd/src/lib.rs"] = "use uv_distribution_types::dist::Dist;\nuse uv_distribution_types::name::Name;\n";
		const d = await digestOf(base, head);
		const same = d.changes.filter((c) => c.group === "sameEdit");
		expect(same).toHaveLength(1);
		expect(same[0]!.kind).toBe("Same edit ×35");
		expect(same[0]!.paths).toHaveLength(35);
		const odd = d.changes.find((c) => c.paths[0] === "crates/odd/src/lib.rs")!;
		expect(odd.kind).toBe("Similar, not identical");
		expect(odd.group).not.toBe("folded");
	});

	test("a default parameter added is folded only when no call passes it", async () => {
		const before = "export function fee(amount: number) {\n  return Math.round(amount * 0.029 + 30);\n}\n";
		const after = "export function fee(amount: number, now: Date = new Date()) {\n  return Math.round(amount * 0.029 + 30);\n}\n";
		const kept = await digestOf({ "fee.ts": before }, { "fee.ts": after }, { "use.ts": "fee(100);\nconst b = fee(total);\n" });
		const k = kept.changes.find((c) => c.id === "fee.ts#function:fee")!;
		expect([k.group, k.kind, k.proof?.holds]).toEqual(["folded", "Default parameter added", true]);
		const passed = await digestOf({ "fee.ts": before }, { "fee.ts": after }, { "use.ts": "fee(100, clock.now());\n" });
		const p = passed.changes.find((c) => c.id === "fee.ts#function:fee")!;
		expect([p.group, p.proof?.holds]).toEqual(["readFirst", false]);
	});

	test("a file with no grammar is read as lines, never folded, and named", async () => {
		const d = await digestOf({ "notes.md": "# a\n" }, { "notes.md": "# a\n\nb\n" });
		expect(d.changes[0]!.readAs).toBe("Lines");
		expect(d.changes[0]!.group).toBe("readFirst");
		expect(d.stats.unparsed).toEqual([{ path: "notes.md", reason: "noGrammar" }]);
	});

	test("a file that fails to parse is read as lines", async () => {
		const d = await digestOf({ "a.ts": "export const a = 1;\n" }, { "a.ts": "export const a = (;\n" });
		expect(d.stats.unparsed).toEqual([{ path: "a.ts", reason: "parseError" }]);
		expect(d.changes[0]!.group).toBe("readFirst");
	});
});

test("every listed language is compared by structure", async () => {
	const samples: Record<string, [string, string]> = {
		"a.ts": ["export function f(a: number) {\n  return a;\n}\n", "export function f(a: number) {\n  return a + 1;\n}\n"],
		"a.tsx": ["export function F() {\n  return <div />;\n}\n", "export function F() {\n  return <span />;\n}\n"],
		"a.js": ["function f(a) {\n  return a;\n}\n", "function f(a) {\n  return a + 1;\n}\n"],
		"a.rs": ["fn f() -> u8 {\n    1\n}\n", "fn f() -> u8 {\n    2\n}\n"],
		"a.go": ["package m\n\nfunc F() int {\n\treturn 1\n}\n", "package m\n\nfunc F() int {\n\treturn 2\n}\n"],
		"a.py": ["def f():\n    return 1\n", "def f():\n    return 2\n"],
		"a.tf": ['variable "x" {\n  type = string\n}\n', 'variable "x" {\n  type = number\n}\n'],
		"a.sql": ["CREATE TABLE foo (id int);\n", "CREATE TABLE foo (id bigint);\n"],
		"a.json": ['{"a": {"b": 1}}\n', '{"a": {"b": 2}}\n'],
		"a.yaml": ["a:\n  b: 1\n", "a:\n  b: 2\n"],
		"a.toml": ["[a]\nb = 1\n", "[a]\nb = 2\n"],
	};
	const d = await digestOf(Object.fromEntries(Object.entries(samples).map(([p, [a]]) => [p, a])), Object.fromEntries(Object.entries(samples).map(([p, [, b]]) => [p, b])));
	expect(d.stats.unparsed).toEqual([]);
	expect(d.stats.parsers).toEqual(["Go", "HCL", "JSON", "JavaScript", "Python", "Rust", "SQL", "TOML", "TSX", "TypeScript", "YAML"]);
	for (const path of Object.keys(samples)) expect(d.changes.some((c) => c.paths[0] === path && c.readAs.endsWith(", structure") && c.symbol !== null)).toBe(true);
});

describe("readers by meaning", () => {
	test("lockfile formats give packages and versions", () => {
		expect([...parseBunLock('{ "lockfileVersion": 1, "packages": { "zod": ["zod@4.1.0", "", {}, "sha"], }, }')!]).toEqual([["zod", new Set(["4.1.0"])]]);
		expect([...parsePackageLock('{"packages": {"": {}, "node_modules/@a/b": {"version": "1.0.0"}}}')!]).toEqual([["@a/b", new Set(["1.0.0"])]]);
		expect([...parseTomlPackages('[[package]]\nname = "serde"\nversion = "1.0.200"\n')!]).toEqual([["serde", new Set(["1.0.200"])]]);
		expect([...parseGoSum("golang.org/x/net v0.20.0 h1:abc=\ngolang.org/x/net v0.20.0/go.mod h1:def=\n")!]).toEqual([["golang.org/x/net", new Set(["v0.20.0"])]]);
	});

	test("a lockfile whose versions moved without a manifest asking stays open", () => {
		const before = '[[package]]\nname = "serde"\nversion = "1.0.200"\n\n[[package]]\nname = "rand"\nversion = "0.8.0"\n';
		const after = before.replace("1.0.200", "1.0.210").replace("0.8.0", "0.9.0");
		const matching = readLockfile("Cargo.lock", before, after, [{ path: "Cargo.toml", lines: ['serde = "1.0.210"', 'rand = "0.9"'] }])!;
		expect(matching.proof).toMatchObject({ rule: "Matches the manifests", holds: true });
		const stray = readLockfile("Cargo.lock", before, after, [{ path: "Cargo.toml", lines: ['serde = "1.0.210"'] }])!;
		expect(stray.proof.holds).toBe(false);
		expect(stray.proof.detail).toContain("rand");
	});

	test("a snapshot table the SQL does not create keeps the snapshot open, with the reason", () => {
		const snap = (tables: object) => JSON.stringify({ id: "x", prevId: "y", version: "6", tables });
		const t = (name: string) => ({ [name]: { name, columns: { id: { name: "id", type: "integer" } }, indexes: {}, foreignKeys: {} } });
		const read = readSnapshot("drizzle/meta/0002_snapshot.json", "drizzle/meta/0001_snapshot.json", snap(t("a")), snap({ ...t("a"), ...t("b"), ...t("c") }), [{ path: "drizzle/0002_x.sql", text: "CREATE TABLE `b` (`id` integer);" }])!;
		expect(read.proof.holds).toBe(false);
		expect(read.proof.detail).toContain("c");
		const ok = readSnapshot("drizzle/meta/0002_snapshot.json", "drizzle/meta/0001_snapshot.json", snap(t("a")), snap({ ...t("a"), ...t("b") }), [{ path: "drizzle/0002_x.sql", text: "CREATE TABLE `b` (`id` integer);" }])!;
		expect(ok.proof.holds).toBe(true);
	});
});

