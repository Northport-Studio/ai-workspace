import { afterEach, describe, expect, test } from "bun:test";
import { tempDir } from "@yard/shared/testing";
import { DesktopBackend, newLogLines, startFailureReason } from "./backend.ts";
import { fixtureDeps } from "./fixtures.ts";
import { serveDesktop } from "./server.ts";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { guessWebUrl, hostDesktopDeps, LOCAL_API_URL, LOCAL_WEB_URL, normalizeApiUrl, serverKind } from "./host.ts";

describe("Yard for desktop's backend", () => {
	test("Connect runs `yard connect` with one code for the browser: no key or token passes through the window, and the account is read from the saved key", async () => {
		const calls: { args: string[]; stdin?: string; argv?: string[] }[] = [];
		const prepared: unknown[] = [];
		const opened: string[] = [];
		let saved = false;
		const deps = {
			...fixtureDeps("welcome"),
			yardCli: ["yard"],
			account: async () => (saved ? { apiUrl: "https://api.useyard.app", user: { id: "usr_alex", name: "Alex Rivera", email: "alex@example.com" }, orgs: [] } : null),
			openUrl: async (url: string) => void opened.push(url),
			yard: async (args: string[], on: (e: never) => void, stdin?: string, argv?: string[]) => {
				calls.push({ args, stdin, argv });
				on({ type: "connect", code: "HQ4M-7TZC", verifyUrl: "https://useyard.app/connect?code=HQ4M-7TZC", expiresAt: "2026-11-25T10:00:00Z" } as never);
				saved = true;
				on({ type: "connected", runners: [{ name: "ALEX-PC", scope: "personal", orgName: null }] } as never);
				return 0;
			},
			prepareDataDir: (dir: string, owner: unknown) => void prepared.push({ dir, owner }),
		};
		const backend = new DesktopBackend(deps);
		await backend.refreshAccount();
		expect(backend.account).toBeNull();
		expect(await backend.connect()).toBe(true);
		expect(calls).toEqual([{ args: ["connect", "--server", "https://api.useyard.app", "--service", "--mode", "docker", "--no-install-docker", "--no-browser", "--data-dir", "C:\\Users\\alex\\yard"], stdin: undefined, argv: ["yard"] }]);
		expect(opened).toEqual(["https://useyard.app/connect?code=HQ4M-7TZC"]);
		// The desktop's control level is saved before the runner first starts; the owner once the key names them.
		expect(prepared).toEqual([
			{ dir: "C:\\Users\\alex\\yard", owner: null },
			{ dir: "C:\\Users\\alex\\yard", owner: { userId: "usr_alex", name: "Alex Rivera" } },
		]);
		const state = await backend.state();
		expect(state.account?.user.name).toBe("Alex Rivera");
		// Set up to the end: no setup screen.
		expect(state.finishing).toBe(false);
	});

	test("a connection the web app in the window started opens no browser and connects only after the person's yes here", async () => {
		const opened: string[] = [];
		const answers: { file: string; yes: boolean }[] = [];
		let args: string[] = [];
		let answered: (yes: boolean) => void = () => {};
		const backend = new DesktopBackend({
			...fixtureDeps("welcome"),
			openUrl: async (url: string) => void opened.push(url),
			answerConnect: (file: string, yes: boolean) => (answers.push({ file, yes }), answered(yes)),
			yard: async (a: string[], on: (e: never) => void) => {
				args = a;
				on({ type: "connect", code: "HQ4M-7TZC", verifyUrl: "https://useyard.app/connect?code=HQ4M-7TZC", expiresAt: "2026-11-25T10:00:00Z" } as never);
				const yes = await new Promise<boolean>((done) => {
					answered = done;
					on({ type: "confirm", orgs: ["you", "Northport"] } as never);
				});
				if (!yes) return 1;
				on({ type: "connected", runners: [{ name: "ALEX-PC", scope: "personal", orgName: null }] } as never);
				return 0;
			},
		});
		// Nothing waits for an answer yet: a yes now does nothing.
		expect(backend.confirmConnect(true)).toBe(false);
		const done = backend.connect({ embedded: true });
		await Bun.sleep(5);
		expect(args).toContain("--confirm-file");
		expect(args[args.indexOf("--confirm-file") + 1]).toEndWith("connect-confirm");
		expect(opened).toEqual([]);
		const state = await backend.state();
		expect(state.connecting).toBeNull();
		expect(state.confirming).toEqual({ orgs: ["you", "Northport"] });
		expect(backend.confirmConnect(true)).toBe(true);
		expect(await done).toBe(true);
		expect(answers.map((a) => a.yes)).toEqual([true]);
		expect((await backend.state()).confirming).toBeNull();
	});

	test("a connection whose runner setup stopped leads with the setup screen, and Finish setting up carries on with `yard runner up`", async () => {
		const calls: string[][] = [];
		const deps = {
			...fixtureDeps("setup"),
			yard: async (args: string[], on: (e: never) => void) => {
				calls.push(args);
				if (args[0] === "connect") {
					on({ type: "connected", runners: [{ name: "ALEX-PC", scope: "personal", orgName: null }] } as never);
					on({ type: "next", text: "Docker is not installed", error: null } as never);
					return 1;
				}
				return 0;
			},
		};
		const backend = new DesktopBackend(deps);
		await backend.refreshAccount();
		expect(await backend.connect()).toBe(false);
		expect((await backend.state()).finishing).toBe(true);
		expect(await backend.finishSetup({ mode: "direct" })).toBe(true);
		expect(calls[1]).toEqual(["up", "--service", "--mode", "direct", "--yes", "--no-install-docker", "--data-dir", "C:\\Users\\alex\\yard"]);
		expect((await backend.state()).finishing).toBe(false);
	});

	test("choosing not to run workspaces here connects the yard command only: no setup screen", async () => {
		const backend = new DesktopBackend({ ...fixtureDeps("terminal-only"), yard: async (_args: string[], on: (e: never) => void) => (on({ type: "connected", runners: [] } as never), 0) });
		await backend.refreshAccount();
		expect(await backend.connect()).toBe(true);
		const state = await backend.state();
		expect(state.finishing).toBe(false);
		expect(state.setUp).toBe(false);
		expect(state.account).not.toBeNull();
	});

	test("while the browser is waited for, the window shows the code; organizations are added and removed through the CLI", async () => {
		const calls: string[][] = [];
		const backend = new DesktopBackend({ ...fixtureDeps("computer"), yard: async (args: string[]) => (calls.push(args), 0) });
		await backend.refreshAccount();
		const waiting = new DesktopBackend(fixtureDeps("welcome"));
		await waiting.refreshAccount();
		void waiting.connect();
		await Bun.sleep(5);
		expect((await waiting.state()).connecting).toMatchObject({ code: "HQ4M-7TZC", verifyUrl: "https://useyard.app/connect/runner?code=HQ4M-7TZC" });

		expect((await backend.state()).connections.map((c) => c.orgName)).toEqual([null, "Northport"]);
		await backend.addOrganizations();
		await backend.removeOrganization("org_northport");
		await expect(backend.removeOrganization("default")).rejects.toThrow();
		await backend.service("stop");
		expect(calls.map((a) => a.slice(0, 2))).toEqual([["connect", "--add"], ["remove-org", "org_northport"], ["service", "stop"]]);
		const logs = await backend.logs();
		expect(logs.join("\n")).not.toContain("yrn_abcdefghijklmnop");
		expect((await backend.testConnection()).ok).toBe(true);
	});

	test("it leads with the failing check (Docker installed but stopped is YRD-DOCKER-002 with its fix and guide); switching to running without containers makes the problem go", async () => {
		const backend = new DesktopBackend(fixtureDeps("problem"));
		await backend.refreshAccount();
		await backend.check();
		const before = await backend.state();
		// The runner's loopback listener, from its status: what the bridge's `desktop_info.localDirect` carries.
		expect(before.localDirect).toBe("http://127.0.0.1:41873");
		expect(before.problem).toMatchObject({ code: "YRD-DOCKER-002", fix: "start-docker", guide: "https://useyard.app/docs/troubleshooting/docker-not-running" });
		expect(before.setUp).toBe(true);
		expect(await backend.setMode("direct")).toBe(true);
		const state = await backend.state();
		expect(state.mode).toBe("direct");
		expect(state.problem).toBeNull();
		expect(state.task).toMatchObject({ kind: "mode", ok: true });
	});

	test("the checks follow the mode saved in the app's own folder, not the default one", async () => {
		const asked: { dataDir: string; mode: string }[] = [];
		const deps = { ...fixtureDeps("problem"), savedMode: (dir: string) => (dir === "C:\\Users\\alex\\yard" ? ("direct" as const) : null), checks: async (dataDir: string, mode: "docker" | "direct") => (asked.push({ dataDir, mode }), []) };
		const backend = new DesktopBackend(deps);
		await backend.check("docker");
		// A runner set up without containers keeps its mode, whatever the setup screen chose.
		expect(asked).toEqual([{ dataDir: "C:\\Users\\alex\\yard", mode: "direct" }]);
		expect((await backend.state()).mode).toBe("direct");
	});

	test("the window's yes is --yes: installing a dependency, and setting up without containers", async () => {
		const calls: string[][] = [];
		const backend = new DesktopBackend({ ...fixtureDeps("setup"), yard: async (args: string[]) => (calls.push(args), 0) });
		await backend.install("docker");
		await backend.refreshAccount();
		expect(await backend.check("direct")).toContainEqual(expect.objectContaining({ id: "python", state: "ready" }));
		expect((await backend.state()).mode).toBe("direct");
		await backend.finishSetup();
		expect(calls).toEqual([
			["install", "docker", "--yes"],
			["up", "--service", "--mode", "direct", "--yes", "--no-install-docker", "--data-dir", "C:\\Users\\alex\\yard"],
		]);
	});

	test("support details hold version, OS, checks and log lines, with tokens taken out", async () => {
		const text = await new DesktopBackend(fixtureDeps("problem")).supportDetails();
		for (const part of ["Yard for desktop 0.14.0 on win32", "YRD-DOCKER-002", "runner_link_up"]) expect(text).toContain(part);
		expect(text).not.toContain("yrn_abcdefghijklmnop");
	});

	test("a CLI-installed runner is offered to be managed, not a second install", async () => {
		const backend = new DesktopBackend({ ...fixtureDeps("setup"), existingRunners: () => [{ dataDir: "/home/alex/.yard", desktop: false, enrolled: true }] });
		const state = await backend.state();
		expect(state.existing).toEqual([{ dataDir: "/home/alex/.yard", desktop: false, enrolled: true }]);
		expect(state.setUp).toBe(false);
	});
});

/** The window's server for a backend, stopped after the test, and its requests with the session key. */
const servers: { stop(): void }[] = [];
afterEach(() => {
	for (const s of servers.splice(0)) s.stop();
});
function serve(backend: DesktopBackend) {
	const server = serveDesktop(backend, { ui: null });
	servers.push(server);
	const get = (path: string) => fetch(`${server.url}${path}`, { headers: { "x-yard-desktop-key": server.key } });
	const post = (path: string, body: unknown) => fetch(`${server.url}${path}`, { method: "POST", headers: { "x-yard-desktop-key": server.key, "content-type": "application/json" }, body: JSON.stringify(body) });
	return { ...server, get, post };
}

describe("the window's server", () => {
	test("answers only with the session key, from its own origin, on 127.0.0.1", async () => {
		const server = serve(new DesktopBackend(fixtureDeps("computer")));
		const url = `${server.url}/api/state`;
		expect((await fetch(url)).status).toBe(403);
		expect((await fetch(url, { headers: { "x-yard-desktop-key": "wrong" } })).status).toBe(403);
		expect((await fetch(url, { headers: { "x-yard-desktop-key": server.key, origin: "https://evil.example" } })).status).toBe(403);
		expect((await fetch(url.replace("127.0.0.1", "localhost"), { headers: { "x-yard-desktop-key": server.key } })).status).toBe(403);
		const ok = await server.get("/api/state");
		expect(ok.status).toBe(200);
		expect(((await ok.json()) as { runner: { connected: boolean } }).runner.connected).toBe(true);
	});
});

describe("the Automatic updates switch", () => {
	test("turned off, the window offers the waiting version; Update now asks the running runner", async () => {
		const asked: string[] = [];
		const base = fixtureDeps("computer");
		const deps = { ...base, control: async (dir: string, req: Parameters<typeof base.control>[1]) => (asked.push(req.op), base.control(dir, req)) };
		const backend = new DesktopBackend(deps);
		expect((await backend.state()).updates).toMatchObject({ auto: true, available: null });
		const { post } = serve(backend);
		expect((await post("/api/updates/auto", { on: false })).status).toBe(200);
		expect((await backend.state()).updates).toMatchObject({ auto: false, available: "0.15.0" });
		expect((await post("/api/updates/auto", { on: "no" })).status).toBe(400);
		expect(await (await post("/api/updates/now", {})).json()).toEqual({ installing: "0.15.0" });
		expect(asked).toContain("update-now");
		// Not running in the background: Update now says so.
		await expect(new DesktopBackend(fixtureDeps("setup")).updateNow()).rejects.toThrow("not running");
	});

	test("Start runner answers at once and the poll shows how it went: a start can outlast a request", async () => {
		let finish: (code: number) => void = () => {};
		const backend = new DesktopBackend({
			...fixtureDeps("stopped"),
			yard: (args: string[], on: (e: never) => void) =>
				new Promise<number>((resolve) => {
					finish = (code) => {
						if (code !== 0) on({ type: "detail", text: "the service did not come up (not loaded)" } as never);
						resolve(code);
					};
				}),
		});
		const res = await serve(backend).post("/api/runner/service", { action: "start" });
		expect(await res.json()).toEqual({ started: true });
		expect((await backend.state()).task).toMatchObject({ kind: "service", label: "Starting Yard on this computer", running: true });
		finish(1);
		await Bun.sleep(5);
		expect((await backend.state()).task).toMatchObject({ kind: "service", running: false, ok: false, events: [{ type: "detail", text: "the service did not come up (not loaded)" }] });
	});

	test("after an app update, the service's older copy of yard is replaced and a runner that does not run is started", async () => {
		const calls: string[][] = [];
		const yard = async (args: string[]) => (calls.push(args), 0);
		let refreshed = 0;
		expect(await new DesktopBackend({ ...fixtureDeps("stopped"), yard, refreshYard: async () => (refreshed++, true) }).upgradeRunner()).toBe("started");
		expect(calls.map((a) => a.slice(0, 2))).toEqual([["service", "start"]]);
		// Start refreshes the copy too, so the start above checked it twice.
		expect(refreshed).toBe(2);

		// A runner that runs keeps running: it takes the new copy at its next restart.
		expect(await new DesktopBackend({ ...fixtureDeps("computer"), yard, refreshYard: async () => true }).upgradeRunner()).toBe("replaced");
		// Not updated (the copy is as new as this app, or newer): nothing at all.
		expect(await new DesktopBackend({ ...fixtureDeps("stopped"), yard, refreshYard: async () => false }).upgradeRunner()).toBe("current");
		// Not set up here: nothing either.
		expect(await new DesktopBackend({ ...fixtureDeps("setup"), refreshYard: async () => true }).upgradeRunner()).toBe("current");
		expect(calls).toHaveLength(1);
	});

	test("a control pipe that never answers is counted as no runner within 6 s, and the trace the window shows says where it waited", async () => {
		const backend = new DesktopBackend(fixtureDeps("hang"));
		await backend.refreshAccount();
		const server = serve(backend);
		const pending = backend.state();
		await Bun.sleep(50);
		// The trace answers while the state request waits.
		const { lines } = (await (await server.get("/api/trace?after=0")).json()) as { lines: { n: number; text: string }[] };
		expect(lines.map((l) => l.text)).toContain("Asking Yard on this computer how it is (control pipe)…");
		expect((await pending).runner).toBeNull();
		const texts = backend.trace.map((l) => l.text);
		expect(texts.some((t) => t.includes("gave no answer within 6 s"))).toBe(true);
		expect(texts).toContain("Ready: showing the window");
		// Only newer lines after a given one.
		const after = lines.at(-1)!.n;
		const more = (await (await server.get(`/api/trace?after=${after}`)).json()) as { lines: { n: number }[] };
		expect(more.lines.every((l) => l.n > after)).toBe(true);
	}, 15_000);

	test("Start on a runner set up in a terminal (no service yet) installs the service, run from a copy in the data folder", async () => {
		const calls: { args: string[]; argv?: string[] }[] = [];
		const deps = {
			...fixtureDeps("stopped"),
			serviceInstalled: () => false,
			installYard: (dir: string) => [`${dir}\\bin\\yard.exe`, "runner"],
			yard: async (args: string[], _on: unknown, _stdin?: string, argv?: string[]) => (calls.push({ args, argv }), 0),
		};
		const backend = new DesktopBackend(deps);
		expect((await backend.state()).serviceInstalled).toBe(false);
		await backend.service("start");
		expect(calls).toEqual([{ args: ["service", "install", "--data-dir", "C:\\Users\\alex\\yard"], argv: ["C:\\Users\\alex\\yard\\bin\\yard.exe", "runner"] }]);
		// With a service, Start starts it.
		calls.length = 0;
		await new DesktopBackend({ ...deps, serviceInstalled: () => true }).service("start");
		expect(calls[0]!.args.slice(0, 2)).toEqual(["service", "start"]);
	});

	test("direct mode: each workspace gets its own account through yard runner isolate, and its own folders", async () => {
		const calls: string[][] = [];
		const base = fixtureDeps("direct");
		const backend = new DesktopBackend({ ...base, yard: async (args: string[], on: (e: never) => void) => (calls.push(args), base.yard(args, on as never)) });
		expect((await backend.state()).isolation).toEqual({ on: false, accounts: 0, inUse: 0, shared: [] });
		await backend.setIsolation(true);
		await backend.shareFolder("ws_asset_library", "C:\\Users\\alex\\Documents\\game", true, false);
		await backend.shareFolder("ws_marketing_site", "C:\\Users\\alex\\Pictures", true, true);
		await backend.shareFolder("ws_asset_library", "C:\\Users\\alex\\Documents\\game", false);
		await backend.moreAccounts();
		expect(calls.map((a) => a.slice(0, 5))).toEqual([
			["isolate", "on", "--data-dir", "C:\\Users\\alex\\yard"],
			["isolate", "allow", "C:\\Users\\alex\\Documents\\game", "--workspace", "ws_asset_library"],
			["isolate", "allow", "C:\\Users\\alex\\Pictures", "--workspace", "ws_marketing_site"],
			["isolate", "deny", "C:\\Users\\alex\\Documents\\game", "--workspace", "ws_asset_library"],
			["isolate", "more", "--data-dir", "C:\\Users\\alex\\yard"],
		]);
		expect(calls[2]).toContain("--write");
		expect((await backend.state()).isolation).toEqual({ on: true, accounts: 16, inUse: 2, shared: [{ path: "C:\\Users\\alex\\Pictures", write: true, workspace: "ws_marketing_site" }] });
		await expect(backend.shareFolder("ws_asset_library", "  ", true)).rejects.toThrow("enter a folder");
		// With containers it does not apply.
		expect((await new DesktopBackend(fixtureDeps("computer")).state()).isolation).toBeNull();
	});

	test("workspaces are shown by name: asked of the API once, in the background, the id until then", async () => {
		let asked = 0;
		const base = fixtureDeps("computer");
		const backend = new DesktopBackend({ ...base, workspaceNames: async (ids: string[]) => (asked++, base.workspaceNames!(ids)) });
		expect((await backend.state()).workspaceNames).toEqual({});
		await Bun.sleep(5);
		expect((await backend.state()).workspaceNames).toEqual({ ws_asset_library: "Asset library", ws_marketing_site: "Marketing site" });
		await backend.state();
		expect(asked).toBe(1);
	});

	// The copy answers `version --json` like a real yard; this test's own executable stands in for the app's yard.
	test.skipIf(process.platform === "win32")("the service's copy of yard: an older one is replaced with this build, the old one kept beside it; one as new or newer is left alone", async () => {
		const copy = (version: string) => {
			const dir = tempDir("yard-copy-");
			mkdirSync(join(dir, "bin"));
			const bin = join(dir, "bin", "yard");
			writeFileSync(bin, `#!/bin/sh\necho '{"version":"${version}","path":null}'\n`);
			chmodSync(bin, 0o755);
			const deps = hostDesktopDeps({ version: "0.55.3", compiled: true, defaultDataDir: dir, yardArgv: [], serverArgv: [], probe: () => ({}) as never, boxImage: () => "" });
			return { bin, refresh: () => deps.refreshYard!(dir) };
		};
		const older = copy("0.40.0");
		expect(await older.refresh()).toBe(true);
		expect(statSync(older.bin).size).toBe(statSync(process.execPath).size);
		expect(readFileSync(`${older.bin}.old`, "utf8")).toContain("0.40.0");
		// The runner updated itself past this app.
		const newer = copy("0.56.0");
		expect(await newer.refresh()).toBe(false);
		expect(readFileSync(newer.bin, "utf8")).toContain("0.56.0");
		expect(existsSync(`${newer.bin}.old`)).toBe(false);
	});
});

describe("an update that was put back", () => {
	test("leads the window for a day as YRD-UPDATE-001", async () => {
		const deps = { ...fixtureDeps("computer"), updates: () => ({ notice: null, entries: [{ from: "0.14.0", to: "0.15.0", at: new Date().toISOString(), outcome: "rolled_back" }], auto: true, available: null }) };
		const backend = new DesktopBackend(deps);
		await backend.check();
		expect((await backend.state()).problem).toMatchObject({ code: "YRD-UPDATE-001", detail: "0.15.0 did not come online; 0.14.0 runs again" });
	});
});

describe("choosing the server", () => {
	test("the address people type becomes an API origin; anything but http(s) is refused", () => {
		expect(normalizeApiUrl(" api.yard.example.com/ ")).toBe("https://api.yard.example.com");
		expect(normalizeApiUrl("http://10.0.0.5:8787")).toBe("http://10.0.0.5:8787");
		expect(() => normalizeApiUrl("ftp://example.com")).toThrow();
		expect(serverKind("https://api.useyard.app")).toBe("official");
		expect(serverKind(LOCAL_API_URL)).toBe("local");
		expect(serverKind("https://api.yard.example.com")).toBe("custom");
		expect(guessWebUrl("https://api.useyard.app")).toBe("https://useyard.app");
		expect(guessWebUrl(LOCAL_API_URL)).toBe(LOCAL_WEB_URL);
		expect(guessWebUrl("https://yard.example.com")).toBeNull();
	});

	test("switching asks the deps and reads the account again", async () => {
		const used: unknown[] = [];
		let current = { kind: "official" as const, apiUrl: "https://api.useyard.app", webUrl: "https://useyard.app", reachable: true };
		const deps = {
			...fixtureDeps("welcome"),
			useServer: async (kind: "official" | "custom" | "local", apiUrl?: string) => {
				used.push([kind, apiUrl]);
				current = { ...current, kind: kind as "official", apiUrl: apiUrl ?? current.apiUrl };
			},
			server: async () => current,
		};
		const backend = new DesktopBackend(deps);
		await expect(backend.useServer("custom")).rejects.toThrow("address");
		await backend.useServer("custom", "https://api.yard.example.com");
		expect(used).toEqual([["custom", "https://api.yard.example.com"]]);
		expect((await backend.state()).server).toMatchObject({ apiUrl: "https://api.yard.example.com" });
	});
});

describe("a runner older than this app (a terminal install from before, say)", () => {
	const OUTDATED = "2026-12-10T09:00:01Z yard: Not connected: the server closed the link (runner_outdated: Runner v0.51.0 is older than 0.60.0, the oldest supported. Update it: yard update)";

	test("the reason a start failed is read from the lines the runner wrote since, the server's own sentence first", () => {
		expect(startFailureReason(["2026-12-10T09:00:00Z yard: connecting", OUTDATED])).toBe("Runner v0.51.0 is older than 0.60.0, the oldest supported. Update it: yard update");
		expect(startFailureReason(["yard: error: the token was refused by the server"])).toBe("the token was refused by the server");
		expect(startFailureReason(["yard: connecting", "yard: connected"])).toBeNull();
		expect(newLogLines(["a", "b", "c"], ["b", "c", "d", "e"])).toEqual(["d", "e"]);
		expect(newLogLines(["a"], ["x", "y"])).toEqual(["x", "y"]);
		expect(newLogLines(["a", "b"], ["a", "b"])).toEqual([]);
	});

	test("the window shows its version and leads with the problem, whose button updates it", async () => {
		const backend = new DesktopBackend({ ...fixtureDeps("stopped"), runnerYard: async () => ({ path: "/usr/local/bin/yard", version: "0.12.0" }) });
		const state = await backend.state();
		expect(state.runnerVersion).toBe("0.12.0");
		expect(state.problem).toMatchObject({ code: "YRD-UPDATE-002", fix: "update-runner", detail: "/usr/local/bin/yard is 0.12.0; this app has 0.14.0" });
		// As new as this app: no problem.
		const current = new DesktopBackend({ ...fixtureDeps("stopped"), runnerYard: async () => ({ path: "/usr/local/bin/yard", version: "0.14.0" }) });
		expect((await current.state()).problem?.code).not.toBe("YRD-UPDATE-002");
	});

	test("a Start the server refuses fails with the server's reason, not a quiet Not running", async () => {
		let started = false;
		const backend = new DesktopBackend({
			...fixtureDeps("stopped"),
			yard: async (args: string[]) => ((started ||= args[0] === "service" && args[1] === "start"), 0),
			recentLogs: async () => (started ? ["old line", OUTDATED] : ["old line"]),
			startWaitMs: 2_000,
		});
		expect(await backend.service("start")).toBe(false);
		const { task, problem } = await backend.state();
		expect(task).toMatchObject({ kind: "service", running: false, ok: false, error: { code: "YRD-UPDATE-002", fix: "update-runner" } });
		expect(task!.events.at(-1)).toEqual({ type: "detail", text: "Runner v0.51.0 is older than 0.60.0, the oldest supported. Update it: yard update" });
		expect(problem?.code).toBe("YRD-UPDATE-002");
	});

	test("an old line in the log does not fail a Start that may still be coming up", async () => {
		const backend = new DesktopBackend({ ...fixtureDeps("stopped"), yard: async () => 0, recentLogs: async () => [OUTDATED], startWaitMs: 50 });
		expect(await backend.service("start")).toBe(true);
	});

	test("Update Yard here replaces its yard, then starts it; a yard it may not replace fails with why", async () => {
		const calls: string[][] = [];
		let refreshed = 0;
		const yard = async (args: string[]) => (calls.push(args), 0);
		const backend = new DesktopBackend({ ...fixtureDeps("stopped"), yard, refreshYard: async () => (refreshed++, true) });
		await backend.fix("update-runner");
		await Bun.sleep(5);
		expect(refreshed).toBeGreaterThanOrEqual(1);
		expect(calls.map((a) => a.slice(0, 2))).toEqual([["service", "start"]]);

		const denied = new DesktopBackend({
			...fixtureDeps("stopped"),
			yard,
			refreshYard: async () => {
				throw new Error("cannot replace /usr/local/bin/yard (EACCES); update it with: yard update, or run the install script again");
			},
		});
		expect(await denied.updateRunner()).toBe(false);
		expect((await denied.state()).task).toMatchObject({ ok: false, error: { code: "YRD-UPDATE-002" }, events: [{ type: "detail", text: expect.stringContaining("EACCES") }] });
	});
});
