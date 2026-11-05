// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { repoChoice } from "./repo-choice.ts";

describe("repoChoice", () => {
	test("a clone that runs cannot be chosen, and says how far it is", () => {
		expect(repoChoice({ status: "cloning", state: "cloning", error: null, progress: { phase: "receiving", percent: 45 } })).toMatchObject({ disabled: true, note: "Cloning 45%" });
		expect(repoChoice({ status: "cloning", state: "cloning", error: null, progress: { phase: "lfs", percent: 25 } }).note).toBe("Downloading LFS files 25%");
		expect(repoChoice({ status: "cloning", state: "cloning", error: null, progress: null }).note).toBe("Cloning…");
	});
	test("a failed clone cannot be chosen, and gives its reason", () => {
		expect(repoChoice({ status: "error", state: "error", error: "GitHub would not let Yard read northport/game.", progress: null })).toEqual({ disabled: true, note: "Could not be cloned", reason: "GitHub would not let Yard read northport/game.", tone: "danger" });
	});
	test("a clone without its LFS files can be chosen, with the warning", () => {
		expect(repoChoice({ status: "ready", state: "ready", error: "Git LFS files were not downloaded: install git-lfs", progress: null })).toMatchObject({ disabled: false, note: "Incomplete", tone: "warn" });
	});
	test("a ready repository is just chosen", () => {
		expect(repoChoice({ status: "ready", state: "ready", error: null, progress: null })).toEqual({ disabled: false, note: null, reason: null, tone: null });
	});
});
