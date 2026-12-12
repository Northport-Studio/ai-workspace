// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { cloneDetail, repoChoice } from "./repo-choice.ts";

describe("repoChoice", () => {
	test("a clone that runs cannot be chosen, and says how far it is", () => {
		expect(repoChoice({ status: "cloning", state: "cloning", error: null, progress: { phase: "receiving", percent: 45 } })).toMatchObject({ disabled: true, note: "Cloning 45%" });
		expect(repoChoice({ status: "cloning", state: "cloning", error: null, progress: { phase: "lfs", percent: 25 } }).note).toBe("Downloading LFS files 25%");
		expect(repoChoice({ status: "cloning", state: "cloning", error: null, progress: null }).note).toBe("Cloning…");
	});
	test("a failed clone cannot be chosen, and gives its reason", () => {
		expect(repoChoice({ status: "error", state: "error", error: "GitHub would not let Yard read northport/game.", progress: null })).toEqual({ disabled: true, note: "Could not be cloned", reason: "GitHub would not let Yard read northport/game.", tone: "danger" });
	});
	test("a ready repository is just chosen; one without its LFS files can be, with the warning", () => {
		expect(repoChoice({ status: "ready", state: "ready", error: "Git LFS files were not downloaded: install git-lfs", progress: null })).toMatchObject({ disabled: false, note: "Incomplete", tone: "warn" });
		expect(repoChoice({ status: "ready", state: "ready", error: null, progress: null })).toEqual({ disabled: false, note: null, reason: null, tone: null });
	});
});

describe("cloneDetail", () => {
	const now = Date.parse("2026-12-12T12:00:00Z");
	const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();

	test("a running clone says since when it runs and when it last moved, and can be restarted", () => {
		expect(cloneDetail({ status: "cloning", state: "cloning", error: null, syncingAt: at(42), progressAt: at(1) }, now)).toEqual({ timing: "Started 42m ago · last progress 1m ago", lastError: null, stuck: false, action: "Restart clone" });
	});
	test("one silent for a while may be stuck", () => {
		expect(cloneDetail({ status: "cloning", state: "cloning", error: null, syncingAt: at(30), progressAt: at(8) }, now).stuck).toBe(true);
		expect(cloneDetail({ status: "cloning", state: "cloning", error: null, syncingAt: at(20), progressAt: null }, now)).toMatchObject({ timing: "Started 20m ago · no progress reported yet", stuck: true });
	});
	test("a clone tried again after it failed keeps showing why the last attempt failed", () => {
		expect(cloneDetail({ status: "error", state: "fetching", error: "git clone made no progress for 10 minutes and was stopped.", syncingAt: at(2), progressAt: null }, now)).toMatchObject({ lastError: "git clone made no progress for 10 minutes and was stopped.", action: "Restart clone" });
	});
	test("a failed clone can be tried again; a ready repository or an offline one offers nothing", () => {
		expect(cloneDetail({ status: "error", state: "error", error: "x", syncingAt: null, progressAt: null }, now)).toEqual({ timing: null, lastError: null, stuck: false, action: "Try again" });
		expect(cloneDetail({ status: "ready", state: "ready", error: null, syncingAt: null, progressAt: null }, now).action).toBeNull();
		expect(cloneDetail({ status: "error", state: "offline", error: "x", syncingAt: null, progressAt: null }, now).action).toBeNull();
	});
});
