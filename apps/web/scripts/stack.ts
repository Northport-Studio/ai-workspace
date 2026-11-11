/**
 * Boots everything a signed-in page needs, in this process: the API on
 * in-memory Postgres, a stand-in GitHub, one live runner (process driver,
 * scripted agent) and the seeded Northport org with its "Asset library"
 * workspace. Used by the screenshot capture and by `bun run demo`.
 */
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type FakeGithub, startFakeGithub } from "@yard/shared/testing";
import { seed, seedAgents, seedGithub, seedMonkey, seedWorkspace, type Seeded } from "./seed.ts";

/** What the live runner reports with its next pongs instead of its own numbers: its machine, and boxes by workspace id. */
export interface FakeLoad {
	host?: Record<string, number | null>;
	boxes?: Record<string, { container: string | null; cpuPercent: number | null; cpuLimit: number | null; memBytes: number | null; memLimitBytes: number | null }[]>;
}

export interface DemoStack {
	apiUrl: string;
	seeded: Seeded;
	/** Where the live runner keeps its files (workspace homes, documents, state). */
	dataDir: string;
	/** The stand-in GitHub the API and the runner talk to: tests open pull requests on it. */
	github: FakeGithub;
	/**
	 * The live runner: tests take it offline and bring it back on the same data. `freeze` makes it stop answering
	 * without closing its connection, as a laptop that goes to sleep does: the API keeps thinking it is online until
	 * a call to it times out. `stop` then ends the frozen one, and `start` boots a new one. `forceLoad` sets what its
	 * load monitor reads (it never reads the machine here), to hold turns for load. `fakeLoad` replaces the machine and
	 * box numbers its pong reports, for the workspace's "Under load".
	 */
	runner: {
		stop(): Promise<void>;
		start(): Promise<void>;
		freeze(): void;
		fakeLoad(fake: FakeLoad | null): void;
		forceLoad(sample: { cpuPercent: number | null; memPercent: number | null } | null): void;
	};
	/** The API forgets its live copy of a document, as it does a minute after nobody has it open. */
	forgetDoc(docId: string): void;
	stop(): Promise<void>;
}

/** `monkey`: also seeds the monkey workspace (`seedMonkey`), every edge case of the corpus in one place. */
export async function bootDemoStack(options: { webUrl: string; apiPort?: number; monkey?: boolean }): Promise<DemoStack> {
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
			YARD_TEST_ENDPOINTS: "1",
			YARD_ENABLE_FAKE_AGENT: "1",
			// Goals carry on between turns as they do in production (e2e/goals.test.ts follows one to its first stage).
			GOAL_DRIVER: "on",
			// The seeded orgs have several editors and no plan: the demo shows the product, not the limits.
			BILLING: "0",
			GITHUB_API_URL: github.url,
			GITHUB_WEB_URL: github.url,
			GITHUB_APP_ID: "12345",
			GITHUB_APP_SLUG: "yard-dev",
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
	const { currentToken } = await import(join(runnerSrc, "persist.ts"));
	// The real path: on macOS the temporary directory is behind a symlink (/var → /private/var), and paths the runner
	// hands out (resolved through its jail) must start with the same directory tests look under.
	const dataDir = realpathSync(mkdtempSync(join(tmpdir(), "yard-demo-")));
	const boot = async () => {
		const next = new Runner(
			loadConfig({ RUNNER_DATA_DIR: dataDir, RUNNER_DRIVER: "process", RUNNER_UNSAFE_NO_ISOLATION: "1", RUNNER_POSIX_MODE: "off", RUNNER_BOX_IDLE_MINUTES: "0", RUNNER_ENABLE_FAKE_AGENT: "1", RUNNER_LOAD_GATE: "0" }),
			{ docTimings: { materializeMs: 100 }, loginTimeScale: 0.05 },
		);
		// The seeded token is a setup token: after the first connection the runner saved its own token in its place.
		const link = next.connect(api.url, currentToken(dataDir, seeded.runners.online.token));
		await link.waitUntilConnected(10_000);
		return { stop: () => next.stop(), link, load: next.load as { force(sample: unknown): void } };
	};
	let runner: { stop(): Promise<void>; link: unknown; load: { force(sample: unknown): void } } | null = await boot();
	await seedWorkspace(seeded, options.webUrl);
	await seedAgents(seeded, options.webUrl);
	if (options.monkey) seeded.monkey = await seedMonkey(seeded, options.webUrl);

	return {
		apiUrl: api.url,
		seeded,
		dataDir,
		github,
		forgetDoc: (docId) => (api.deps as { rooms: { drop(docId: string): void } }).rooms.drop(docId),
		runner: {
			async stop() {
				await runner?.stop();
				runner = null;
			},
			async start() {
				runner ??= await boot();
			},
			fakeLoad(fake) {
				// The real pong path, with made-up numbers: the runner without containers has no box numbers of its own.
				const link = runner?.link as { options: { hostStats?: () => unknown; boxStats?: () => unknown } } | undefined;
				if (!link) return;
				const own = (link.options as { ownHostStats?: () => unknown }).ownHostStats ?? link.options.hostStats;
				(link.options as { ownHostStats?: () => unknown }).ownHostStats = own;
				let n = 0;
				link.options.hostStats = fake?.host ? () => fake.host : own;
				// The API counts a box snapshot only when it differs from the last one (the runner samples every 30 s): each pong is a new one.
				link.options.boxStats = fake?.boxes
					? () => Object.fromEntries(Object.entries(fake.boxes!).map(([id, boxes]) => [id, boxes.map((b) => ({ ...b, cpuPercent: b.cpuPercent === null ? null : b.cpuPercent + (n++ % 2) / 10 }))]))
					: () => ({});
			},
			forceLoad(sample) {
				runner?.load.force(sample);
			},
			freeze() {
				// The process is still there and so is its socket, but nothing it receives is handled and nothing is sent.
				const link = runner?.link as { handle?: unknown; send?: unknown; watchdog?: ReturnType<typeof setInterval> | null } | undefined;
				if (!link) return;
				if (link.watchdog) clearInterval(link.watchdog);
				link.watchdog = null;
				link.handle = async () => {};
				link.send = () => {};
			},
		},
		async stop() {
			await runner?.stop();
			await api.stop();
			github.stop();
		},
	};
}
