import { compiled } from "../compiled.ts";
import { loadConfig } from "../config.ts";
import { DesktopBackend } from "../desktop/backend.ts";
import { type Fixture, FIXTURES, fixtureDeps } from "../desktop/fixtures.ts";
import { hostDesktopDeps } from "../desktop/host.ts";
import { serveDesktop } from "../desktop/server.ts";
import { RUNNER_VERSION } from "../version.ts";
import { hostProbe } from "./check.ts";
import { fail, say, selfArgv } from "./runner-shared.ts";
import { arg } from "./util.ts";

/**
 * `yard desktop [--ui <dir>] [--port-file <file>] [--port <n>]`: Yard for desktop's backend, started by its window
 * (apps/desktop). Serves the window's pages and its API on 127.0.0.1 until stopped (`desktop/server.ts`).
 */
export async function desktopCommand(): Promise<number> {
	const config = loadConfig();
	// `--fixture <name>`: stand-in machines for screenshots and the window's browser test (desktop/fixtures.ts).
	const fixture = arg("fixture") as Fixture | undefined;
	if (fixture && !FIXTURES.includes(fixture)) {
		fail(`fixtures: ${FIXTURES.join(", ")}`);
		return 1;
	}
	const backend = new DesktopBackend(
		fixture
			? fixtureDeps(fixture)
			: hostDesktopDeps({
					version: RUNNER_VERSION,
					compiled,
					defaultDataDir: config.dataDir,
					yardArgv: selfArgv(),
					serverArgv: [...selfArgv().slice(0, -1), "server"],
					probe: hostProbe,
					boxImage: () => loadConfig().boxImage,
				}),
	);
	backend.note(`Yard for desktop ${RUNNER_VERSION} on ${process.platform}, data folder ${backend.dataDir}`);
	await backend.refreshAccount();
	// After an update of the app: the service's copy of yard is brought up to this build, and started if it is not running.
	if (!fixture) void backend.upgradeRunner().catch(() => {});
	// `cli-runner` opens as a real start does: no checks run before the window's first state.
	if (fixture && fixture !== "cli-runner") {
		await backend.check();
		if (fixture === "setup") void backend.install("docker");
	}
	const ui = arg("ui") ?? null;
	const server = serveDesktop(backend, { ui, port: arg("port") ? Number(arg("port")) : undefined, portFile: arg("port-file") });
	// The key goes to whoever started this (the window), never into a log.
	if (!arg("port-file")) say(`${server.url}/#key=${server.key}`);
	await new Promise<void>((resolve) => {
		process.on("SIGINT", resolve);
		process.on("SIGTERM", resolve);
	});
	server.stop();
	return 0;
}
