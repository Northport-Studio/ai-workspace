import { describe, expect, test } from "bun:test";
import { parseWindowsListing, type WindowsListing, WindowsProcessTracker, windowsSignalArgv } from "./procs.ts";

const T0 = 1_800_000_000_000;

/** A tracker over a listing the test changes, with a clock it sets. */
function setup() {
	let listing: WindowsListing = { processes: [], ports: [] };
	let now = T0;
	const tracker = new WindowsProcessTracker(async () => listing, 0, () => now);
	return {
		tracker,
		set: (l: WindowsListing) => void (listing = l),
		at: (ms: number) => void (now = ms),
	};
}

const proc = (pid: number, ppid: number, startedAt: number, args: string) => ({ pid, ppid, startedAt, args });

describe("which workspace and turn a Windows process belongs to", () => {
	test("what a turn started, and everything below it, carries the turn; a terminal's work only its box", async () => {
		const { tracker, set, at } = setup();
		tracker.register(100, { box: "ctr-1", turn: "evc_a" });
		tracker.register(200, { box: "ctr-1", turn: "" });
		at(T0 + 5_000);
		set({
			processes: [
				proc(4, 0, T0 - 1e6, "System"),
				proc(100, 1, T0 - 50, "node claude.js"),
				proc(110, 100, T0 + 1_000, "bash.exe -c godot --path game"),
				proc(120, 110, T0 + 1_200, "godot.exe --path game"),
				proc(200, 1, T0 - 10, "bash.exe -l"),
				proc(210, 200, T0 + 2_000, "bun run dev"),
				proc(300, 1, T0, "explorer.exe"),
			],
			ports: [
				{ port: 5173, address: "127.0.0.1", pid: 210 },
				{ port: 6007, address: "0.0.0.0", pid: 120 },
				{ port: 135, address: "0.0.0.0", pid: 4 },
			],
		});
		const tagged = await tracker.tagged("ctr-1");
		expect(tagged.map((p) => [p.pid, p.turn])).toEqual([
			[100, "evc_a"],
			[110, "evc_a"],
			[120, "evc_a"],
		]);
		expect(await tracker.tagged("ctr-2")).toEqual([]);
		const ports = await tracker.ports("ctr-1");
		expect(ports).toEqual([
			{ port: 5173, address: "127.0.0.1", pid: 210, ancestors: [200], command: "bun run dev" },
			{ port: 6007, address: "0.0.0.0", pid: 120, ancestors: [110, 100], command: "godot.exe --path game" },
		]);
		// The PC's own ports are nobody's workspace.
		expect((await tracker.ports("ctr-2")).length).toBe(0);
	});

	test("work that outlives its shell keeps its tags; a reused pid does not inherit them", async () => {
		const { tracker, set, at } = setup();
		tracker.register(100, { box: "ws-1", turn: "evc_b" });
		at(T0 + 1_000);
		set({ processes: [proc(100, 1, T0 - 20, "node codex.js"), proc(150, 100, T0 + 500, "python -m http.server")], ports: [] });
		expect((await tracker.tagged("ws-1")).map((p) => p.pid)).toEqual([100, 150]);
		// The CLI ended; the server it started runs on, its parent gone.
		at(T0 + 10_000);
		set({ processes: [proc(150, 100, T0 + 500, "python -m http.server")], ports: [] });
		expect((await tracker.tagged("ws-1")).map((p) => [p.pid, p.turn])).toEqual([[150, "evc_b"]]);
		// pid 100 comes back as an unrelated program, with a child: neither is the turn's.
		set({ processes: [proc(150, 100, T0 + 500, "python -m http.server"), proc(100, 1, T0 + 9_000, "notepad.exe"), proc(160, 100, T0 + 9_500, "child.exe")], ports: [] });
		expect((await tracker.tagged("ws-1")).map((p) => p.pid)).toEqual([150]);
	});

	test("the listing as PowerShell prints it, one-element arrays included", () => {
		const one = parseWindowsListing('{"procs":{"pid":5,"ppid":1,"start":1800000000000,"args":"a.exe"},"ports":{"port":80,"address":"::","pid":5}}');
		expect(one).toEqual({ processes: [{ pid: 5, ppid: 1, startedAt: 1800000000000, args: "a.exe" }], ports: [{ port: 80, address: "::", pid: 5 }] });
		expect(parseWindowsListing("garbage")).toEqual({ processes: [], ports: [] });
		expect(parseWindowsListing('{"procs":[{"pid":0},{"pid":7,"args":null}],"ports":[{"port":70000}]}')).toEqual({ processes: [{ pid: 7, ppid: 0, startedAt: 0, args: "" }], ports: [] });
	});

	test("stopping: TERM asks each program to close, KILL ends its tree", () => {
		expect(windowsSignalArgv("TERM", ["120", "-110", "120"])).toEqual([
			["taskkill", "/PID", "120"],
			["taskkill", "/PID", "110"],
		]);
		expect(windowsSignalArgv("KILL", ["-110"])).toEqual([["taskkill", "/T", "/F", "/PID", "110"]]);
	});
});
