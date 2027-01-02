// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { stepPath } from "./step-path.ts";

const folder = { slug: "fix-login", repos: ["atlas"] };

describe("a tool call's path in the turn card", () => {
	test("reads from the item's repository, with either separator", () => {
		expect(stepPath("C:\\Users\\Sam\\yard\\home\\fix-login\\atlas\\apps\\web\\src\\login.ts", folder)).toBe("apps/web/src/login.ts");
		expect(stepPath("C:/Users/Sam/yard/home/fix-login/atlas/apps/web/src/login.ts", folder)).toBe("apps/web/src/login.ts");
		expect(stepPath("/home/ws/workspace/fix-login/atlas/src/login.ts", folder)).toBe("src/login.ts");
		expect(stepPath("atlas\\src\\login.ts", folder)).toBe("src/login.ts");
	});

	test("from the item's folder for its own files, and with the repository's name when there are several", () => {
		expect(stepPath("/home/ws/workspace/fix-login/notes.md", folder)).toBe("notes.md");
		expect(stepPath("~/workspace/fix-login/api/src/a.ts", { slug: "fix-login", repos: ["atlas", "api"] })).toBe("api/src/a.ts");
	});

	test("outside the item's folder only the end is kept; a relative path and a URL stay", () => {
		expect(stepPath("C:\\Users\\Sam\\other\\deep\\down\\config.json", folder)).toBe("…/deep/down/config.json");
		expect(stepPath("/etc/hosts", folder)).toBe("/etc/hosts");
		expect(stepPath("./src/login.ts", null)).toBe("src/login.ts");
		expect(stepPath("https://example.com/a/b/c/d", folder)).toBe("https://example.com/a/b/c/d");
	});
});
