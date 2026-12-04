import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";

/**
 * The `yard` command in a box (`docker/box/yard.ts`) against a stand-in relay: a request another box's relay took
 * (`wrong_box`) is asked once more under a new id; any other refusal, and a second `wrong_box`, are printed as Yard said.
 */
const YARD = join(import.meta.dir, "../../../docker/box/yard.ts");

async function run(answers: Record<string, unknown>[]): Promise<{ code: number; stderr: string; stdout: string; asked: string[] }> {
	const dir = mkdtempSync(join(tmpdir(), "yard-cli-"));
	const env = { ...process.env, YARD_BOX_SESSION: "e30.c2ln", YARD_RUN_DIR: dir, YARD_CLI_DIR: join(dir, "cli") };
	const proc = Bun.spawn(["bun", YARD, "whoami"], { env, stdout: "pipe", stderr: "pipe" });
	const asked: string[] = [];
	const relay = (async () => {
		while (proc.exitCode === null) {
			const names = existsSync(env.YARD_CLI_DIR) ? readdirSync(env.YARD_CLI_DIR) : [];
			for (const name of names) {
				if (!/^\d+-[0-9a-f]+\.json$/.test(name)) continue;
				const file = join(env.YARD_CLI_DIR, name);
				const body = JSON.parse(readFileSync(file, "utf8")) as { request: { op: string } };
				rmSync(file);
				asked.push(body.request.op);
				writeFileSync(file.replace(/\.json$/, ".result.json"), JSON.stringify(answers[asked.length - 1] ?? { ok: false, code: "extra", error: "Asked too often." }));
			}
			await Bun.sleep(20);
		}
	})();
	const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	await relay;
	rmSync(dir, { recursive: true, force: true });
	return { code, stdout, stderr, asked };
}

const wrongBox = { ok: false, code: "wrong_box", error: "This request reached Yard from another box of yours. Run it again." };
const whoami = { ok: true, data: { user: "alex", role: "member", workspaceName: "Atlas", workspace: "atlas" } };

test("a request another box took is asked once more", async () => {
	const out = await run([wrongBox, whoami]);
	expect(out.asked).toEqual(["whoami", "whoami"]);
	expect(out.code).toBe(0);
	expect(out.stdout).toContain("alex");
}, 20_000);

test("a second wrong_box is printed as Yard said it, without a third try", async () => {
	const out = await run([wrongBox, wrongBox]);
	expect(out.asked).toEqual(["whoami", "whoami"]);
	expect(out.code).not.toBe(0);
	expect(out.stderr).toContain("reached Yard from another box");
}, 20_000);

test("an outdated runner's refusal is printed as it is, once", async () => {
	const error = "This workspace's runner (0.55.0) hands a member's yard requests to the wrong box. Update the runner to 0.56.0 or newer (yard update on its machine), then run the command again.";
	const out = await run([{ ok: false, code: "runner_outdated", error }]);
	expect(out.asked).toEqual(["whoami"]);
	expect(out.stderr).toContain("runner (0.55.0)");
	expect(out.stderr).not.toContain("does not know this box's session");
}, 20_000);
