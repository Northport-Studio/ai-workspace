import { describe, expect, test } from "bun:test";
import { manualRunnerUpdate } from "./version.ts";

describe("manualRunnerUpdate", () => {
	const api = "https://api.useyard.app/";
	test("a Windows build before 0.50.2 is reinstalled with the PowerShell installer", () => {
		const manual = manualRunnerUpdate({ version: "0.49.0", capabilities: { os: "win32" } }, api);
		expect(manual?.kind).toBe("windows-reinstall");
		expect(manual?.command).toBe("irm https://api.useyard.app/install.ps1 | iex");
	});
	test("Windows from 0.50.2 on, and other systems, update themselves", () => {
		expect(manualRunnerUpdate({ version: "0.50.2", capabilities: { os: "win32" } }, api)).toBeNull();
		expect(manualRunnerUpdate({ version: "0.10.0", capabilities: { os: "linux" } }, api)).toBeNull();
		expect(manualRunnerUpdate({ version: null, capabilities: { os: "win32" } }, api)).toBeNull();
	});
	test("a checkout gets git pull and bun install in its folder", () => {
		const manual = manualRunnerUpdate({ version: "0.51.0", capabilities: { os: "linux", install: "checkout", checkoutRoot: "/src/ai-workspace" } }, api);
		expect(manual).toMatchObject({ kind: "checkout", command: 'cd "/src/ai-workspace" && git pull --ff-only && bun install' });
	});
});
