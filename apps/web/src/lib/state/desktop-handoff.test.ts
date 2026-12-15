// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import { BrowserSignIn, type HandoffApi } from "./desktop-handoff.svelte.ts";

const START = { code: "ABCD-EFGH", secret: "s3cret-s3cret", verifyUrl: "https://useyard.app/desktop/signin?code=ABCD-EFGH", interval: 2, expiresAt: "2026-12-15T00:00:00Z" };

function fake(answers: Array<"pending" | "approved" | "denied" | "expired" | Error>) {
	const seen: string[] = [];
	const calls: HandoffApi = {
		start: async () => START,
		redeem: async (secret) => {
			seen.push(secret);
			const a = answers.shift() ?? "pending";
			if (a instanceof Error) throw a;
			return { status: a };
		},
	};
	return { calls, seen };
}

describe("BrowserSignIn", () => {
	test("opens the browser on the page with only the code, and signs the window in once it is confirmed", async () => {
		const { calls, seen } = fake(["pending", new Error("offline"), "approved"]);
		const opened: string[] = [];
		let signedIn = 0;
		const s = new BrowserSignIn(() => void signedIn++, calls, (url) => opened.push(url));
		await s.start();
		expect(opened).toEqual([START.verifyUrl]);
		expect(opened[0]).not.toContain(START.secret);
		expect([s.status, s.code]).toEqual(["waiting", "ABCD-EFGH"]);
		await s.check();
		await s.check();
		expect(s.status).toBe("waiting");
		await s.check();
		expect([s.status, signedIn]).toEqual(["done", 1]);
		expect(seen).toEqual([START.secret, START.secret, START.secret]);
		// Done: no more checks.
		await s.check();
		expect(seen.length).toBe(3);
		s.stop();
	});

	test("refused or expired in the browser stops asking; cancel forgets the secret", async () => {
		const denied = fake(["denied"]);
		const a = new BrowserSignIn(() => {}, denied.calls, () => {});
		await a.start();
		await a.check();
		expect(a.status).toBe("denied");

		const waiting = fake([]);
		const b = new BrowserSignIn(() => {}, waiting.calls, () => {});
		await b.start();
		b.stop();
		expect([b.status, b.code]).toEqual(["idle", null]);
		await b.check();
		expect(waiting.seen).toEqual([]);
	});
});
