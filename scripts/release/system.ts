/**
 * What differs per system (the control socket is a named pipe on Windows, the update guard swaps executables), checked
 * on each before a desktop build: `bun run release check --system`, run by the release workflow on macOS, Windows and
 * Linux.
 *
 * 1. The tests of local control, the desktop backend, dependency checks and updates.
 * 2. `yard desktop --fixture computer` answers only a request that carries its key.
 * 3. `yard runner check --json` runs to its `done` line. GitHub's hosted machines lack things a person's computer
 *    would have (macOS ones have no container engine), so a check that finds something missing (exit 1, with its
 *    `done` line) passes; one that stops without finishing, or ends otherwise, fails.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReleaseError, root, run } from "./common.ts";

const TESTS = ["apps/server/src/control", "apps/server/src/desktop", "apps/server/src/deps", "apps/server/src/desktop-update.test.ts", "apps/server/src/setup-json.test.ts"];
const CLI = join(root, "apps", "server", "src", "cli.ts");

export async function checkSystem(): Promise<void> {
	run(["bun", "test", ...TESTS]);
	await desktopKey();
	await runnerCheck();
}

async function desktopKey(): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "yard-system-"));
	const portFile = join(dir, "desktop.json");
	const port = 47811;
	const proc = Bun.spawn(["bun", CLI, "desktop", "--fixture", "computer", "--port", String(port), "--port-file", portFile], { cwd: root, stdout: "inherit", stderr: "inherit" });
	try {
		for (let i = 0; i < 50 && !(existsSync(portFile) && readFileSync(portFile, "utf8").trim()); i++) await Bun.sleep(200);
		if (!existsSync(portFile)) throw new ReleaseError("yard desktop wrote no port file within 10 s");
		const { key } = JSON.parse(readFileSync(portFile, "utf8")) as { key: string };
		const url = `http://127.0.0.1:${port}/api/state`;
		const without = await fetch(url);
		if (without.status !== 403) throw new ReleaseError(`yard desktop answered ${without.status} without its key (want 403)`);
		const withKey = await fetch(url, { headers: { "x-yard-desktop-key": key } });
		// The state nests the runner's status; somewhere in it the fixture says it is connected.
		const body = await withKey.text();
		if (!withKey.ok || !body.includes('"connected":true')) throw new ReleaseError(`yard desktop with its key: ${withKey.status}, not connected`);
		console.log("✓ yard desktop answers with its key only");
	} finally {
		proc.kill();
		await proc.exited;
		rmSync(dir, { recursive: true, force: true });
	}
}

async function runnerCheck(): Promise<void> {
	const proc = Bun.spawn(["bun", CLI, "runner", "check", "--json"], { cwd: root, stdout: "pipe", stderr: "inherit" });
	const out = await new Response(proc.stdout).text();
	const code = await proc.exited;
	process.stdout.write(out);
	const done = out
		.split("\n")
		.filter((line) => line.includes('"type":"done"'))
		.at(-1);
	if (!done) throw new ReleaseError(`yard runner check stopped before its done line (exit ${code})`);
	const reported = (JSON.parse(done) as { exitCode?: number }).exitCode;
	if (reported !== code) throw new ReleaseError(`yard runner check said exit ${reported} but exited ${code}`);
	if (code > 1) throw new ReleaseError(`yard runner check exited ${code}`);
	if (code === 1) console.log(`::notice::yard runner check found something missing on this ${process.platform} machine (see above); expected on GitHub's hosted machines.`);
}
