// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import { type Runner, runnerComposeNotice } from "./runners.svelte.ts";

/** A runner as the list has it; only what the notice reads matters. */
const runner = (composeFile: number | null | undefined) => ({ capabilities: { composeFile } }) as unknown as Runner;

describe("runnerComposeNotice", () => {
	test("tells to redeploy a runner deployed from an older compose file", () => {
		const notice = runnerComposeNotice(runner(1), 2);
		expect(notice).toContain("New Docker Compose file: version 2");
		expect(notice).toContain("deployed from version 1");
	});

	test("says nothing for a current file, a runner not deployed from it, or no version served", () => {
		expect(runnerComposeNotice(runner(2), 2)).toBeNull();
		expect(runnerComposeNotice(runner(3), 2)).toBeNull();
		expect(runnerComposeNotice(runner(null), 2)).toBeNull();
		expect(runnerComposeNotice(runner(undefined), 2)).toBeNull();
		expect(runnerComposeNotice(runner(1), 0)).toBeNull();
		expect(runnerComposeNotice({ capabilities: null } as unknown as Runner, 2)).toBeNull();
	});
});
