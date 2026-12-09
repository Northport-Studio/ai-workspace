// @ts-expect-error bun:test types are not part of the web app's
import { describe, expect, test } from "bun:test";
import { allowingIn, choiceOf, choosing, hiddenIn, leakReport } from "./personal-context.ts";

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

describe("what a member chose for a thing's personal data", () => {
	const data = { fields: ["Contact.email", "Contact.name"], allowed: [], allowedIn: [{ chat: "other", fields: ["Contact.email", "Contact.name"] }], never: ["usr_bo"] };

	test("ask each time is the default; This chat once allowed there; Never once chosen", () => {
		expect(choiceOf(data, "this", "usr_ann")).toBe("ask");
		expect(choiceOf(data, "other", "usr_ann")).toBe("chat");
		expect(choiceOf(data, "other", "usr_bo")).toBe("never");
		expect(choiceOf(null, "this", "usr_ann")).toBe("ask");
	});

	test("a member who chose Never reads none of them, even where allowed", () => {
		expect(hiddenIn(data, "other", "usr_bo")).toEqual(["Contact.email", "Contact.name"]);
		expect(hiddenIn(data, "other", "usr_ann")).toEqual([]);
	});

	test("This chat allows every field there and takes Never back", () => {
		const next = choosing(data, "this", "usr_bo", "chat");
		expect(next.never).toEqual([]);
		expect(hiddenIn(next, "this", "usr_bo")).toEqual([]);
		expect(next.allowedIn).toContainEqual({ chat: "other", fields: ["Contact.email", "Contact.name"] });
	});

	test("Never and Ask each time take this chat's allowance back; Never is kept per member", () => {
		const never = choosing(data, "other", "usr_ann", "never");
		expect(never.never).toEqual(["usr_bo", "usr_ann"]);
		expect(never.allowedIn).toEqual([]);
		const ask = choosing(data, "other", "usr_bo", "ask");
		expect(ask.never).toEqual([]);
		expect(ask.allowedIn).toEqual([]);
		expect(choiceOf(ask, "other", "usr_bo")).toBe("ask");
	});

	test("a leak report is a bug that names the thing and the chat", () => {
		const report = leakReport("Ann Lee", "cnv_1");
		expect(report.kind).toBe("bug");
		expect(report.title).toContain("Ann Lee");
		expect(report.body).toContain("cnv_1");
	});
});
