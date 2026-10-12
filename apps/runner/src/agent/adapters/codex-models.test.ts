/** Codex's models and the model it ran, against what the real CLI prints (fixtures captured from codex-cli 0.162.1). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { codex, parseCodexModels } from "./codex.ts";

const fixture = (name: string) => readFileSync(join(import.meta.dir, "__fixtures__", name), "utf8");

test("the models the CLI lists for the account, in its own order, without the hidden ones", () => {
	const models = parseCodexModels(fixture("codex-debug-models.json"));
	expect(models.map((m) => m.id)).toEqual(["gpt-6.1-sol", "gpt-6-astra", "gpt-6-sol", "gpt-6-luna", "gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna", "gpt-5.5"]);
	expect(models[0]).toEqual({ id: "gpt-6.1-sol", name: "GPT-6.1-Sol", efforts: ["low", "medium", "high", "xhigh", "max", "ultra"] });
	expect(parseCodexModels("not json")).toEqual([]);
});

test("the model a session ran is read from its record; a session id that is not one is never put in a command", () => {
	expect(codex.modelOf!(fixture("codex-rollout-turn-context.jsonl"))).toBe("gpt-6.1-sol");
	expect(codex.modelOf!("")).toBeNull();
	const argv = codex.modelQuery!("01a12d99-e5d1-7092-9796-3fcb4522a6ba")!;
	expect(argv.at(-1)).toBe("01a12d99-e5d1-7092-9796-3fcb4522a6ba");
	expect(codex.modelQuery!("x; rm -rf /")).toBeNull();
});

test("no model picked: no --model, so the CLI runs the default of the account's plan", () => {
	expect(codex.argv({ prompt: "", model: null, effort: null } as never)).not.toContain("--model");
	expect(codex.argv({ prompt: "", model: "gpt-6-luna", effort: null } as never)).toEqual(expect.arrayContaining(["--model", "gpt-6-luna"]));
});
