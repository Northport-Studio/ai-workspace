import { describe, expect, test } from "bun:test";
import { APPROVAL_TIMEOUT_MS, CONTROL_ERRORS } from "@yard/shared/protocol";
import { desktopDownloads } from "../v1/runner-releases.ts";
import { RunnerCallError } from "./link-registry.ts";

describe("local control as the API answers it", () => {
	test("a call the machine's owner refused or did not answer is a 409 in their words", () => {
		const denied = new RunnerCallError(CONTROL_ERRORS.needsApproval, "The owner of this computer said no.");
		expect(denied.status).toBe(409);
		expect(denied.code).toBe("needs_owner_approval");
		expect(denied.message).toBe("Waiting for the owner of this computer to approve. Ask them to open Yard on it. The owner of this computer said no.");
		const paused = new RunnerCallError(CONTROL_ERRORS.paused, "The owner of this computer paused it: nothing new starts until they resume it.");
		expect(paused.status).toBe(409);
		expect(paused.message).toStartWith("Paused by its owner");
		expect(new RunnerCallError("runner_updating", "This computer installs an update…").status).toBe(409);
		// Other runner errors keep their status.
		expect(new RunnerCallError("timeout", "x").status).toBe(504);
		expect(APPROVAL_TIMEOUT_MS).toBe(5 * 60_000);
	});

	test("Yard for desktop's downloads are offered only where they are published", () => {
		expect(desktopDownloads(undefined)).toBeNull();
		expect(desktopDownloads(" ")).toBeNull();
		expect(desktopDownloads("https://downloads.example.com/yard/")).toEqual({
			macArm: "https://downloads.example.com/yard/Yard-macos-arm64.dmg",
			macIntel: "https://downloads.example.com/yard/Yard-macos-x64.dmg",
			windows: "https://downloads.example.com/yard/Yard-windows-x64.exe",
			linux: "https://downloads.example.com/yard/Yard-linux-x64.AppImage",
		});
	});
});
