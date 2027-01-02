import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { BoxCliOp } from "@yard/shared/protocol";
import { tempDir } from "@yard/shared/testing";

/** `yard item show|describe` in a box (`docker/box/yard.ts`) against a stand-in relay, as box-research-cli.test.ts does. */
const YARD = join(import.meta.dir, "../../../docker/box/yard.ts");
const ITEM = { key: "SHED-41", title: "Tidy the shed", status: "todo", description: "# Plan\n\nSweep first.", version: 3, updatedBy: "Ada", updatedAt: new Date().toISOString(), url: "https://yard.test/acme/SHED/items/SHED-41" };

const MADE: Record<string, unknown> = {
	"item.create": { ...ITEM, key: "SHED-42", title: "Fix the gutter", attached: true, notStarted: "No agent account is connected" },
	"item.attach": { ...ITEM, attached: true },
	"automation.create": { id: "aut_1", title: "Rain alert", slug: "rain-alert", path: ".yard/automations/rain-alert.flow", instructions: "Write flow.yaml.", url: "https://yard.test/acme/SHED/automations/aut_1" },
};

async function yard(args: string[], setup?: (work: string) => void, stdin?: string) {
	const dir = tempDir("yard-item-");
	const work = join(dir, "workspace");
	mkdirSync(work, { recursive: true });
	setup?.(work);
	const env = { ...process.env, HOME: dir, USERPROFILE: dir, YARD_BOX_SESSION: "e30.c2ln", YARD_RUN_DIR: dir, YARD_CLI_DIR: join(dir, "cli") };
	const proc = Bun.spawn(["bun", YARD, ...args], { env, cwd: work, stdin: stdin === undefined ? "ignore" : new Blob([stdin]), stdout: "pipe", stderr: "pipe" });
	const asked: Record<string, unknown>[] = [];
	const relay = (async () => {
		while (proc.exitCode === null) {
			for (const name of existsSync(env.YARD_CLI_DIR) ? readdirSync(env.YARD_CLI_DIR) : []) {
				if (!/^\d+-[0-9a-f]+\.json$/.test(name)) continue;
				const file = join(env.YARD_CLI_DIR, name);
				const body = JSON.parse(readFileSync(file, "utf8")) as { request: Record<string, unknown> & { op: string } };
				rmSync(file);
				asked.push(body.request);
				const data = MADE[body.request.op] ? MADE[body.request.op] : body.request.op === "item.describe" ? { ...ITEM, description: body.request.markdown, version: 4, changed: true } : ITEM;
				writeFileSync(file.replace(/\.json$/, ".result.json"), JSON.stringify({ ok: true, data }));
			}
			await Bun.sleep(20);
		}
	})();
	const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	await relay;
	return { code, stdout, stderr, asked };
}

describe("yard item", () => {
	test("show prints the description and its version", async () => {
		const out = await yard(["item", "show", "SHED-41"]);
		expect(out.stderr).toBe("");
		expect(out.asked).toEqual([{ op: "item.show", item: "SHED-41" }]);
		expect(() => BoxCliOp.parse(out.asked[0])).not.toThrow();
		expect(out.stdout).toContain("description v3 by Ada");
		expect(out.stdout).toContain("Sweep first.");
	}, 30_000);

	test("describe reads the Markdown from a file or stdin, with --base", async () => {
		const fromFile = await yard(["item", "describe", "SHED-41", "--file", "d.md", "--base", "3"], (work) => writeFileSync(join(work, "d.md"), "New text"));
		expect(fromFile.asked).toEqual([{ op: "item.describe", item: "SHED-41", markdown: "New text", base: 3 }]);
		expect(() => BoxCliOp.parse(fromFile.asked[0])).not.toThrow();
		expect(fromFile.stdout).toContain("description v4");
		const fromStdin = await yard(["item", "describe", "SHED-41", "-"], undefined, "Piped");
		expect(fromStdin.asked).toEqual([{ op: "item.describe", item: "SHED-41", markdown: "Piped" }]);
	}, 30_000);

	test("create makes a task of the chat, attach takes one that exists", async () => {
		const made = await yard(["item", "create", "Fix the gutter", "--file", "d.md", "--start"], (work) => writeFileSync(join(work, "d.md"), "It drips."));
		expect(made.asked).toEqual([{ op: "item.create", title: "Fix the gutter", markdown: "It drips.", start: true }]);
		expect(() => BoxCliOp.parse(made.asked[0])).not.toThrow();
		expect(made.stdout).toContain("Made SHED-42  Fix the gutter; this chat is attached to it");
		expect(made.stdout).toContain("No agent started on it: No agent account is connected");
		const attached = await yard(["item", "attach", "SHED-41"]);
		expect(attached.asked).toEqual([{ op: "item.attach", item: "SHED-41" }]);
		expect(attached.stdout).toContain("This chat is now the chat of SHED-41");
	}, 30_000);

	test("automation create prints its folder and how it is written", async () => {
		const out = await yard(["automation", "create", "Rain alert"]);
		expect(out.asked).toEqual([{ op: "automation.create", title: "Rain alert" }]);
		expect(() => BoxCliOp.parse(out.asked[0])).not.toThrow();
		expect(out.stdout).toContain("~/workspace/.yard/automations/rain-alert.flow/");
		expect(out.stdout).toContain("Write flow.yaml.");
		const none = await yard(["automation", "create"]);
		expect(none.code).toBe(1);
		expect(none.asked).toHaveLength(0);
	}, 30_000);

	test("describe without text, or with a base that is not a number, prints the usage", async () => {
		const out = await yard(["item", "describe", "SHED-41", "--file", "d.md", "--base", "new"]);
		expect(out.code).toBe(1);
		expect(out.asked).toHaveLength(0);
		expect(out.stderr).toContain("usage: yard item");
	}, 30_000);
});
