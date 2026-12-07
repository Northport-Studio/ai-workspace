import { describe, expect, test } from "bun:test";
import { DesktopBackend, redactSecrets } from "./backend.ts";
import { fixtureDeps } from "./fixtures.ts";
import { serveDesktop } from "./server.ts";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hostDesktopDeps, LOCAL_API_URL, normalizeApiUrl, serverKind } from "./host.ts";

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
		expect((await waiting.state()).connecting).toEqual({ code: "HQ4M-7TZC", verifyUrl: "https://useyard.app/connect/runner?code=HQ4M-7TZC" });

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

	test("a dependency is installed only through `install --yes`, the window's yes", async () => {
		const calls: string[][] = [];
		const backend = new DesktopBackend({ ...fixtureDeps("setup"), yard: async (args: string[]) => (calls.push(args), 0) });
		await backend.install("docker");
		expect(calls).toEqual([["install", "docker", "--yes"]]);
	});

	test("it leads with the failing check: Docker installed but stopped is YRD-DOCKER-002 with its fix and guide", async () => {
		const backend = new DesktopBackend(fixtureDeps("problem"));
		await backend.refreshAccount();
		await backend.check();
		const state = await backend.state();
		expect(state.problem).toMatchObject({ code: "YRD-DOCKER-002", fix: "start-docker", guide: "https://useyard.app/docs/troubleshooting/docker-not-running" });
		expect(state.setUp).toBe(true);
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

	test("setting up without containers passes the person's confirmation as --yes", async () => {
		const calls: string[][] = [];
		const backend = new DesktopBackend({ ...fixtureDeps("setup"), yard: async (args: string[]) => (calls.push(args), 0) });
		await backend.refreshAccount();
		expect(await backend.check("direct")).toContainEqual(expect.objectContaining({ id: "python", state: "ready" }));
		expect((await backend.state()).mode).toBe("direct");
		await backend.finishSetup();
		expect(calls[0]).toEqual(["up", "--service", "--mode", "direct", "--yes", "--no-install-docker", "--data-dir", "C:\\Users\\alex\\yard"]);
	});

	test("a Docker runner whose engine is stopped switches to running without containers, and the Docker problem goes", async () => {
		const backend = new DesktopBackend(fixtureDeps("problem"));
		await backend.refreshAccount();
		await backend.check();
		expect((await backend.state()).problem?.code).toBe("YRD-DOCKER-002");
		expect(await backend.setMode("direct")).toBe(true);
		const state = await backend.state();
		expect(state.mode).toBe("direct");
		expect(state.problem).toBeNull();
		expect(state.task).toMatchObject({ kind: "mode", ok: true });
	});

	test("support details hold version, OS, checks and log lines, with tokens taken out", async () => {
		const backend = new DesktopBackend(fixtureDeps("problem"));
		const text = await backend.supportDetails();
		expect(text).toContain("Yard for desktop 0.14.0 on win32");
		expect(text).toContain("YRD-DOCKER-002");
		expect(text).toContain("runner_link_up");
		expect(text).not.toContain("yrn_abcdefghijklmnop");
		expect(redactSecrets("Authorization: Bearer yard_0123456789abcdef and ghs_abcdefghijklmnop")).toBe("Authorization: [redacted] and [redacted]");
	});

	test("a CLI-installed runner is offered to be managed, not a second install", async () => {
		const backend = new DesktopBackend({ ...fixtureDeps("setup"), existingRunners: () => [{ dataDir: "/home/alex/.yard", desktop: false, enrolled: true }] });
		const state = await backend.state();
		expect(state.existing).toEqual([{ dataDir: "/home/alex/.yard", desktop: false, enrolled: true }]);
		expect(state.setUp).toBe(false);
	});
});

describe("the window's server", () => {
	test("answers only with the session key, from its own origin, on 127.0.0.1", async () => {
		const server = serveDesktop(new DesktopBackend(fixtureDeps("computer")), { ui: null });
		try {
			const url = `${server.url}/api/state`;
			expect((await fetch(url)).status).toBe(403);
			expect((await fetch(url, { headers: { "x-yard-desktop-key": "wrong" } })).status).toBe(403);
			expect((await fetch(url, { headers: { "x-yard-desktop-key": server.key, origin: "https://evil.example" } })).status).toBe(403);
			expect((await fetch(url.replace("127.0.0.1", "localhost"), { headers: { "x-yard-desktop-key": server.key } })).status).toBe(403);
			const ok = await fetch(url, { headers: { "x-yard-desktop-key": server.key } });
			expect(ok.status).toBe(200);
			expect(((await ok.json()) as { runner: { connected: boolean } }).runner.connected).toBe(true);
		} finally {
			server.stop();
		}
	});
});

describe("the Automatic updates switch", () => {
	test("turned off, the window offers the waiting version; Update now asks the running runner", async () => {
		const asked: string[] = [];
		const base = fixtureDeps("computer");
		const deps = { ...base, control: async (dir: string, req: Parameters<typeof base.control>[1]) => (asked.push(req.op), base.control(dir, req)) };
		const backend = new DesktopBackend(deps);
		expect((await backend.state()).updates).toMatchObject({ auto: true, available: null });
		const server = serveDesktop(backend, { ui: null });
		try {
			const post = (path: string, body: unknown) => fetch(`${server.url}${path}`, { method: "POST", headers: { "x-yard-desktop-key": server.key, "content-type": "application/json" }, body: JSON.stringify(body) });
			expect((await post("/api/updates/auto", { on: false })).status).toBe(200);
			expect((await backend.state()).updates).toMatchObject({ auto: false, available: "0.15.0" });
			expect((await post("/api/updates/auto", { on: "no" })).status).toBe(400);
			expect(await (await post("/api/updates/now", {})).json()).toEqual({ installing: "0.15.0" });
			expect(asked).toContain("update-now");
		} finally {
			server.stop();
		}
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
		const server = serveDesktop(backend, { ui: null });
		try {
			const res = await fetch(`${server.url}/api/runner/service`, { method: "POST", headers: { "x-yard-desktop-key": server.key, "content-type": "application/json" }, body: JSON.stringify({ action: "start" }) });
			expect(await res.json()).toEqual({ started: true });
			expect((await backend.state()).task).toMatchObject({ kind: "service", label: "Starting Yard on this computer", running: true });
			finish(1);
			await Bun.sleep(5);
			expect((await backend.state()).task).toMatchObject({ kind: "service", running: false, ok: false, events: [{ type: "detail", text: "the service did not come up (not loaded)" }] });
		} finally {
			server.stop();
		}
	});

	test("after an app update, the service's older copy of yard is replaced and a runner that does not run is started", async () => {
		const calls: string[][] = [];
		let refreshed = 0;
		const deps = { ...fixtureDeps("stopped"), yard: async (args: string[]) => (calls.push(args), 0), refreshYard: async () => (refreshed++, true) };
		expect(await new DesktopBackend(deps).upgradeRunner()).toBe("started");
		expect(calls.map((a) => a.slice(0, 2))).toEqual([["service", "start"]]);
		// Start refreshes the copy too, so the start above checked it twice.
		expect(refreshed).toBe(2);

		// A runner that runs keeps running: it takes the new copy at its next restart.
		const running = { ...fixtureDeps("computer"), yard: async (args: string[]) => (calls.push(args), 0), refreshYard: async () => true };
		expect(await new DesktopBackend(running).upgradeRunner()).toBe("replaced");
		// Not updated (the copy is as new as this app, or newer): nothing at all.
		const current = { ...fixtureDeps("stopped"), yard: async (args: string[]) => (calls.push(args), 0), refreshYard: async () => false };
		expect(await new DesktopBackend(current).upgradeRunner()).toBe("current");
		// Not set up here: nothing either.
		expect(await new DesktopBackend({ ...fixtureDeps("setup"), refreshYard: async () => true }).upgradeRunner()).toBe("current");
		expect(calls).toHaveLength(1);
	});

	test(
		"a control pipe that never answers is counted as no runner within 6 s, and the trace the window shows says where it waited",
		async () => {
			const backend = new DesktopBackend(fixtureDeps("hang"));
			await backend.refreshAccount();
			const server = serveDesktop(backend, { ui: null });
			try {
				const pending = backend.state();
				await Bun.sleep(50);
				// The trace answers while the state request waits.
				const res = await fetch(`${server.url}/api/trace?after=0`, { headers: { "x-yard-desktop-key": server.key } });
				const { lines } = (await res.json()) as { lines: { n: number; text: string }[] };
				expect(lines.map((l) => l.text)).toContain("Asking Yard on this computer how it is (control pipe)…");
				const state = await pending;
				expect(state.runner).toBeNull();
				const texts = backend.trace.map((l) => l.text);
				expect(texts.some((t) => t.includes("gave no answer within 6 s"))).toBe(true);
				expect(texts).toContain("Ready: showing the window");
				// Only newer lines after a given one.
				const after = lines.at(-1)!.n;
				const more = (await (await fetch(`${server.url}/api/trace?after=${after}`, { headers: { "x-yard-desktop-key": server.key } })).json()) as { lines: { n: number }[] };
				expect(more.lines.every((l) => l.n > after)).toBe(true);
			} finally {
				server.stop();
			}
		},
		15_000,
	);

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

	test("Update now says so when Yard is not running in the background", async () => {
		await expect(new DesktopBackend(fixtureDeps("setup")).updateNow()).rejects.toThrow("not running");
	});
});

describe("the service's copy of yard after an app update", () => {
	// The copy answers `version --json` like a real yard; this test's own executable stands in for the app's yard.
	const setUp = (version: string) => {
		const dir = mkdtempSync(join(tmpdir(), "yard-copy-"));
		mkdirSync(join(dir, "bin"));
		const bin = join(dir, "bin", "yard");
		writeFileSync(bin, `#!/bin/sh\necho '{"version":"${version}","path":null}'\n`);
		chmodSync(bin, 0o755);
		const deps = hostDesktopDeps({ version: "0.55.3", compiled: true, defaultDataDir: dir, yardArgv: [], serverArgv: [], probe: () => ({}) as never, boxImage: () => "" });
		return { dir, bin, deps };
	};

	test.skipIf(process.platform === "win32")("an older copy is replaced with this build, the old one kept beside it", async () => {
		const { dir, bin, deps } = setUp("0.40.0");
		try {
			expect(await deps.refreshYard!(dir)).toBe(true);
			expect(statSync(bin).size).toBe(statSync(process.execPath).size);
			expect(readFileSync(`${bin}.old`, "utf8")).toContain("0.40.0");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test.skipIf(process.platform === "win32")("a copy as new or newer (the runner updated itself) is left alone", async () => {
		const { dir, bin, deps } = setUp("0.56.0");
		try {
			expect(await deps.refreshYard!(dir)).toBe(false);
			expect(readFileSync(bin, "utf8")).toContain("0.56.0");
			expect(existsSync(`${bin}.old`)).toBe(false);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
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
