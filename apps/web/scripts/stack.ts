/**
 * Boots everything a signed-in page needs, in this process: the API on
 * in-memory Postgres, a stand-in GitHub, one live runner (process driver,
 * scripted agent) and the seeded Northport org with its "Asset library"
 * workspace. Used by the screenshot capture and by `bun run demo`.
 */
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startFakeGithub } from "@horus/shared/testing";
import { seed, seedAgents, seedGithub, seedWorkspace, type Seeded } from "./seed.ts";

export interface DemoStack {
	apiUrl: string;
	seeded: Seeded;
	/** Where the live runner keeps its files (workspace homes, documents, state). */
	dataDir: string;
	/** The live runner: tests take it offline and bring it back on the same data. */
	runner: { stop(): Promise<void>; start(): Promise<void> };
	stop(): Promise<void>;
}

export async function bootDemoStack(options: { webUrl: string; apiPort?: number }): Promise<DemoStack> {
	const apiSrc = join(import.meta.dir, "..", "..", "api", "src");
	const { bootApi } = await import(join(apiSrc, "index.ts"));
	const { loadEnv } = await import(join(apiSrc, "env.ts"));
	// The API needs its own public URL (upload links), so the port is chosen before it boots.
	let apiPort = options.apiPort ?? 0;
	if (!apiPort) {
		const probe = Bun.serve({ port: 0, fetch: () => new Response() });
		apiPort = probe.port!;
		await probe.stop(true);
	}

	const github = startFakeGithub();
	const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
	const api = await bootApi({
		port: apiPort,
		env: loadEnv({
			NODE_ENV: "test",
			WEB_ORIGINS: options.webUrl,
			PUBLIC_WEB_URL: options.webUrl,
			PUBLIC_API_URL: `http://localhost:${apiPort}`,
			HORUS_TEST_ENDPOINTS: "1",
			HORUS_ENABLE_FAKE_AGENT: "1",
			GITHUB_API_URL: github.url,
			GITHUB_WEB_URL: github.url,
			GITHUB_APP_ID: "12345",
			GITHUB_APP_SLUG: "horus-dev",
			GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }).toString().replace(/\n/g, "\\n"),
			GITHUB_APP_CLIENT_ID: "Iv1.demo",
			GITHUB_APP_CLIENT_SECRET: "demo-secret",
			GITHUB_APP_WEBHOOK_SECRET: "whsec_demo",
		}),
	});
	github.installCallback = `${api.url}/v1/github/app/installed`;

	const seeded = await seed(api.url, options.webUrl);
	await seedGithub(seeded, options.webUrl, github);

	// One real runner so pages show a live one next to an offline one.
	const runnerSrc = join(import.meta.dir, "..", "..", "runner", "src");
	const { Runner } = await import(join(runnerSrc, "runner.ts"));
	const { loadConfig } = await import(join(runnerSrc, "config.ts"));
	const dataDir = mkdtempSync(join(tmpdir(), "horus-demo-"));
	const boot = async () => {
		const next = new Runner(
			loadConfig({ HORUS_DATA_DIR: dataDir, HORUS_RUNNER_DRIVER: "process", HORUS_UNSAFE_NO_ISOLATION: "1", HORUS_POSIX_MODE: "off", HORUS_BOX_IDLE_MINUTES: "0", HORUS_ENABLE_FAKE_AGENT: "1" }),
			{ docTimings: { materializeMs: 100 }, loginTimeScale: 0.05 },
		);
		await next.connect(api.url, seeded.runners.online.token).waitUntilConnected(10_000);
		return next;
	};
	let runner: { stop(): Promise<void> } | null = await boot();
	await seedWorkspace(seeded, options.webUrl);
	await seedAgents(seeded, options.webUrl);

	return {
		apiUrl: api.url,
		seeded,
		dataDir,
		runner: {
			async stop() {
				await runner?.stop();
				runner = null;
			},
			async start() {
				runner ??= await boot();
			},
		},
		async stop() {
			await runner?.stop();
			await api.stop();
			github.stop();
		},
	};
}
