import { describe, expect, test } from "bun:test";
import { Need, needKey, needLabel, runnerMeets, runnerNeedState, type NeedCapabilities } from "./needs.ts";

const docker: NeedCapabilities = { os: "linux", driver: "docker", display: false, gpu: [], kvm: null };
const windowsDesktop: NeedCapabilities = { os: "win32", driver: "process", display: true, gpu: ["RTX 4070"] };
const macService: NeedCapabilities = { os: "darwin", driver: "process", display: false, gpu: [] };
const need = (n: Partial<Need>) => Need.parse(n);

describe("runnerMeets", () => {
	test("a Docker runner is a Linux desktop through its virtual display, whatever the machine", () => {
		expect(runnerMeets(docker, need({ os: "linux" }))).toEqual({ ok: true, missing: [] });
		expect(runnerMeets({ ...docker, os: "darwin" }, need({ os: "linux" })).ok).toBe(true);
		expect(runnerMeets(docker, need({ os: "windows" })).missing).toEqual(["runs Linux, not Windows"]);
	});

	test("a real screen needs a direct-mode runner with a signed-in session", () => {
		expect(runnerMeets(docker, need({ realScreen: true })).missing).toEqual(["no signed-in screen"]);
		expect(runnerMeets(windowsDesktop, need({ os: "windows", realScreen: true })).ok).toBe(true);
		expect(runnerMeets(macService, need({ os: "macos", realScreen: true })).missing).toEqual(["no signed-in screen"]);
	});

	test("a desktop on a direct runner needs a display", () => {
		expect(runnerMeets(macService, need({ os: "macos" })).missing).toEqual(["no display"]);
		expect(runnerMeets(macService, need({ os: "macos", desktop: false })).ok).toBe(true);
	});

	test("GPU and KVM", () => {
		expect(runnerMeets(docker, need({ gpu: true, kvm: true })).missing).toEqual(["no GPU", "no KVM"]);
		expect(runnerMeets({ ...docker, gpu: ["A10"], kvm: { gid: 108 } }, need({ gpu: true, kvm: true })).ok).toBe(true);
	});
});

test("needKey and needLabel are stable", () => {
	expect(needKey(need({ os: "windows" }))).toBe("desktop:windows");
	expect(needKey(need({ os: "linux", gpu: true }))).toBe("desktop:linux+gpu");
	expect(needKey(need({ realScreen: true, kvm: true }))).toBe("desktop:any+screen+kvm");
	expect(needLabel(need({ os: "windows", realScreen: true, gpu: true }))).toBe("Windows desktop with a real screen and a GPU");
	expect(needLabel(need({ os: "macos" }))).toBe("macOS desktop");
});

test("runnerNeedState: confirmed only while it still matches and accepts runs", () => {
	expect(runnerNeedState({ meets: { ok: true }, acceptsRemoteRuns: true, confirmed: true })).toBe("confirmed");
	expect(runnerNeedState({ meets: { ok: true }, acceptsRemoteRuns: true, confirmed: false })).toBe("reported");
	expect(runnerNeedState({ meets: { ok: true }, acceptsRemoteRuns: false, confirmed: true })).toBe("not-accepting");
	expect(runnerNeedState({ meets: { ok: false }, acceptsRemoteRuns: true, confirmed: true })).toBe("missing");
});
