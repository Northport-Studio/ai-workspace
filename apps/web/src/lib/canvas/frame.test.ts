// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { frameTarget } from "./frame.ts";

describe("what a link block frames", () => {
	const own = { app: "https://yard.example", api: "https://api.yard.example" };

	test("an ordinary https page is framed as it is", () => {
		expect(frameTarget({ url: "https://docs.northport.dev/guide?x=1" }, own)).toEqual({ src: "https://docs.northport.dev/guide?x=1" });
	});

	test("never Yard's own origins: script plus same-origin in the sandbox would reach into the app", () => {
		expect(frameTarget({ url: "https://yard.example/acme/w/main" }, own)).toEqual({ reason: "own" });
		expect(frameTarget({ url: "https://api.yard.example/v1/auth/me" }, own)).toEqual({ reason: "own" });
	});

	test("only web addresses; plain http only where the app is not on https; a refusing site is not tried", () => {
		for (const url of ["javascript:alert(1)", "data:text/html,<b>x</b>", "file:///etc/passwd", "not a url"]) expect(frameTarget({ url }, own)).toEqual({ reason: "invalid" });
		expect(frameTarget({ url: "http://old.example/" }, own)).toEqual({ reason: "insecure" });
		expect(frameTarget({ url: "http://127.0.0.1:4000/page" }, { app: "http://localhost:5173", api: "http://localhost:8787" })).toEqual({ src: "http://127.0.0.1:4000/page" });
		expect(frameTarget({ url: "https://github.com/", frameable: false }, own)).toEqual({ reason: "refused" });
	});
});
