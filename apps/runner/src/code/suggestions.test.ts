import { existsSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { gitRepo, tempDir } from "@yard/shared/testing";
import { RpcError } from "../rpc.ts";
import { createTestRunner, type TestRunner } from "../testing/harness.ts";

/*
 * Inline suggestions on a worktree's file (plan A19), through the runner as the API calls it: a fake agent suggests,
 * a person accepts one (the file changes) and rejects another (it does not), and a suggestion whose lines moved on
 * is refused as stale instead of being written over someone's edit.
 */
const WS = "ws_codesuggest00000000000000";
const SLUG = "suggest";
const AGENT = { kind: "agent" as const, name: "Claude Code" };
let t: TestRunner;
let home: string;
const at = { workspaceId: WS, container: SLUG, repo: "atlas" };
const file = () => join(home, SLUG, "atlas", "src/buffer.ts");
const read = () => readFileSync(file(), "utf8");
const codeOf = async (run: () => Promise<unknown>): Promise<string> => {
	try {
		await run();
	} catch (err) {
		return err instanceof RpcError ? err.code : String(err);
	}
	return "no error";
};
const suggest = (startLine: number, endLine: number, before: string, after: string, note = "") =>
	t.call("code.suggestions.add", { ...at, suggestion: { path: "src/buffer.ts", startLine, endLine, before, after, note, runId: "run_fake" }, author: AGENT });
const decide = (id: string, decision: "accept" | "reject") => t.call("code.suggestions.decide", { ...at, id, decision });

beforeAll(async () => {
	t = createTestRunner();
	home = (await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x" })).home;
	const remote = await gitRepo({ bare: true, dir: join(tempDir("yard-code-suggest-"), "atlas.git"), files: { "src/buffer.ts": "const size = 10;\nfunction flush() {\n  return size;\n}\nexport { flush };\n" } });
	await t.call("repo.ensure", { workspaceId: WS, slug: "atlas", url: `file://${remote}` });
	await t.call("container.create", { workspaceId: WS, slug: SLUG, repos: [{ slug: "atlas", mode: "worktree", branch: `ctr/${SLUG}`, base: "origin/main" }], blockIds: [], attachments: [] });
});
afterAll(() => t.stop());

describe("code suggestions", () => {
	test("a fake agent's suggestions are listed open, by line, with who made them", async () => {
		const later = await suggest(5, 5, "export { flush };", "export { flush, size };", "Export the size too");
		const first = await suggest(1, 1, "const size = 10;", "const size = 64;", "A larger buffer");
		const { suggestions } = await t.call("code.suggestions.list", { ...at, path: "src/buffer.ts" });
		expect(suggestions.map((s) => s.id)).toEqual([first.id, later.id]);
		expect(suggestions[0]).toMatchObject({ status: "open", author: AGENT, runId: "run_fake", note: "A larger buffer", startLine: 1, endLine: 1 });
		expect(existsSync(join(home, ".yard/run/code-suggestions", `${SLUG}--atlas.json`))).toBe(true);
	});

	test("a suggestion whose lines do not read `before` is refused when made", async () => {
		expect(await codeOf(() => suggest(2, 2, "nope", "x"))).toBe("invalid_suggestion");
		expect(await codeOf(() => t.call("code.suggestions.add", { ...at, suggestion: { path: "../escape.ts", startLine: 1, endLine: 0, before: "", after: "x" }, author: AGENT }))).toBe("invalid_path");
	});

	test("accept rewrites the lines; reject leaves the file", async () => {
		const [first, later] = (await t.call("code.suggestions.list", at)).suggestions;
		const accepted = await decide(first!.id, "accept");
		expect(accepted.status).toBe("accepted");
		expect(read()).toBe("const size = 64;\nfunction flush() {\n  return size;\n}\nexport { flush };\n");
		const rejected = await decide(later!.id, "reject");
		expect(rejected.status).toBe("rejected");
		expect(read()).toContain("export { flush };\n");
		// Decided ones are still shown for a day, after the open ones; accepting again is refused.
		const listed = (await t.call("code.suggestions.list", at)).suggestions;
		expect(listed.map((s) => s.status).sort()).toEqual(["accepted", "rejected"]);
		expect(await codeOf(() => decide(first!.id, "accept"))).toBe("suggestion_decided");
	});

	test("an insert moves the suggestions below it with the lines", async () => {
		const below = await suggest(3, 3, "  return size;", "  return size * 2;");
		const insert = await suggest(1, 0, "", "// The recorder's buffer.");
		await decide(insert.id, "accept");
		const moved = (await t.call("code.suggestions.list", at)).suggestions.find((s) => s.id === below.id)!;
		expect(moved).toMatchObject({ status: "open", startLine: 4, endLine: 4 });
		await decide(below.id, "accept");
		expect(read()).toBe("// The recorder's buffer.\nconst size = 64;\nfunction flush() {\n  return size * 2;\n}\nexport { flush };\n");
	});

	test("accepting after someone changed those lines is refused as stale and the file is kept", async () => {
		const s = await suggest(5, 5, "}", "} // flush");
		writeFileSync(file(), read().replace("}\n", "};\n"));
		const kept = read();
		expect(await codeOf(() => decide(s.id, "accept"))).toBe("suggestion_stale");
		expect(read()).toBe(kept);
		expect((await t.call("code.suggestions.list", at)).suggestions.find((x) => x.id === s.id)?.status).toBe("stale");
	});

	test("a file that became a link is not written through", async () => {
		const outside = join(tempDir("yard-code-outside-"), "secret.txt");
		writeFileSync(outside, "keep\n");
		writeFileSync(join(home, SLUG, "atlas", "link.txt"), "keep\n");
		const s = await t.call("code.suggestions.add", { ...at, suggestion: { path: "link.txt", startLine: 1, endLine: 1, before: "keep", after: "gone" }, author: AGENT });
		const { rmSync } = await import("node:fs");
		rmSync(join(home, SLUG, "atlas", "link.txt"));
		symlinkSync(outside, join(home, SLUG, "atlas", "link.txt"));
		expect(await codeOf(() => decide(s.id, "accept"))).toBe("suggestion_stale");
		expect(readFileSync(outside, "utf8")).toBe("keep\n");
	});
});
