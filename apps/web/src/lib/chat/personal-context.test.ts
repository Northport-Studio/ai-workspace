// @ts-expect-error bun:test types are not part of the web app's
import { describe, expect, test } from "bun:test";
import { allowingIn, hiddenIn } from "./personal-context.ts";

describe("personal data of a dropped thing", () => {
	const data = { fields: ["jira.Priority.reporter", "Text.markdown"], allowed: ["Text.markdown"], allowedIn: [{ chat: "other", fields: ["jira.Priority.reporter"] }] };

	test("what is allowed everywhere or in this chat is not hidden from it", () => {
		expect(hiddenIn(data, "this")).toEqual(["jira.Priority.reporter"]);
		expect(hiddenIn(data, "other")).toEqual([]);
		expect(hiddenIn(null, "this")).toEqual([]);
	});

	test("allowing in one chat keeps the other chats' and the global list", () => {
		const next = allowingIn(data, "this");
		expect(hiddenIn(next, "this")).toEqual([]);
		expect(next.allowed).toEqual(["Text.markdown"]);
		expect(next.allowedIn).toContainEqual({ chat: "other", fields: ["jira.Priority.reporter"] });
	});
});
