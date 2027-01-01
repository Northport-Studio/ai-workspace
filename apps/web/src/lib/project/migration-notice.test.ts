// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { migrationNotice, type MigrationEvent } from "./migration-notice.ts";
import { MigrationWatch } from "./migration-watch.svelte.ts";

describe("migrationNotice", () => {
	test("nothing while live", () => {
		expect(migrationNotice(null).tone).toBe(null);
		expect(migrationNotice({ state: "live", step: "done", error: null }).tone).toBe(null);
	});
	test("a spinner while the move runs, read-only said", () => {
		for (const state of ["pausing", "paused", "moving"] as const) expect(migrationNotice({ state, step: "move", error: null }).tone).toBe("busy");
		expect(migrationNotice({ state: "moving", step: "move", error: null }).detail).toContain("Nothing is lost");
		expect(migrationNotice({ state: "moving", step: "meta", error: null }).title).toBe("Finishing the move…");
	});
	test("a failed move says it was put back", () => {
		const text = migrationNotice({ state: "failed", step: "rollback", error: "disk full" });
		expect(text.tone).toBe("danger");
		expect(text.detail).toContain("put back");
		expect(text.detail).toContain("disk full");
	});
});

describe("MigrationWatch", () => {
	test("starts from the loaded state, follows the project's events, and stops when asked", () => {
		let send: ((event: MigrationEvent) => void) | null = null;
		let stopped = 0;
		const watch = new MigrationWatch("p1", () => "moving", (id, onevent) => {
			expect(id).toBe("p1");
			send = onevent;
			return () => stopped++;
		});
		expect(watch.text.tone).toBe("busy");
		const stop = watch.start();
		send!({ state: "failed", step: "rollback", error: "disk full" });
		expect(watch.current.state).toBe("failed");
		expect(watch.text.detail).toContain("disk full");
		send!({ state: "live", step: "done", error: null });
		expect(watch.text.tone).toBe(null);
		stop();
		expect(stopped).toBe(1);
	});

	test("a live project shows nothing until an event says otherwise", () => {
		const watch = new MigrationWatch("p1", () => "live", () => () => {});
		expect(watch.text.tone).toBe(null);
	});
});
