// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { AppGate } from "@yard/shared/contract";
import { runInputs } from "#lib/automations/automations.svelte.ts";
import { OpenAppState } from "./open-app.svelte.ts";

const opener = (gate: AppGate, o: { signedIn?: boolean; ticket?: () => Promise<{ redirect: string }>; unlock?: () => Promise<{ redirect: string }> } = {}) => {
	const went: string[] = [];
	const s = new OpenAppState("https://tide.northport.run/x", {
		gate: { gate: async () => gate, unlock: o.unlock ?? (async () => ({ redirect: "https://tide.northport.run/?t=g" })) },
		ticket: o.ticket ?? (async () => ({ redirect: "https://tide.northport.run/?t=m" })),
		signedIn: async () => o.signedIn ?? false,
		go: (href) => went.push(href),
	});
	return { s, went };
};

describe("open-app (A70)", () => {
	test("a link app opens straight away", async () => {
		const { s, went } = opener({ access: "link", title: "Tide", host: "tide.northport.run" });
		await s.open();
		expect(went).toEqual(["https://tide.northport.run/x"]);
	});

	test("an org app sends a signed-out visitor to sign in and back", async () => {
		const { s, went } = opener({ access: "org", title: "Tide", host: "tide.northport.run" });
		await s.open();
		expect(went[0]).toStartWith("/signin");
		expect(decodeURIComponent(decodeURIComponent(went[0]!))).toContain("/open-app?url=https://tide.northport.run/x");
	});

	test("a password app asks a guest, and says when the password is wrong", async () => {
		const { s, went } = opener({ access: "password", title: "Tide", host: "tide.northport.run" }, { unlock: () => Promise.reject(Object.assign(new Error("no"), { status: 403 })) });
		await s.open();
		expect(s.phase).toBe("password");
		s.setPassword("nope");
		await s.unlock();
		expect(s.error).toBe("That password is not right.");
		expect(went).toEqual([]);
	});

	test("a signed-in member skips the password; outside the org they are asked", async () => {
		const member = opener({ access: "password", title: "Tide", host: "tide.northport.run" }, { signedIn: true });
		await member.s.open();
		expect(member.went).toEqual(["https://tide.northport.run/?t=m"]);
		const outsider = opener({ access: "password", title: "Tide", host: "tide.northport.run" }, { signedIn: true, ticket: () => Promise.reject(Object.assign(new Error("not yours"), { status: 403 })) });
		await outsider.s.open();
		expect(outsider.s.phase).toBe("password");
		expect(outsider.s.error).toBeNull();
	});
});

describe("automation run inputs (A61)", () => {
	test("numbers and files are parsed; missing required ones are named", () => {
		const out = runInputs(
			[
				{ name: "count", type: "number", required: true },
				{ name: "paths", type: "files" },
				{ name: "note", type: "text", label: "Note", required: true },
			] as never,
			{ count: "3", paths: "a.md, b.md\nc.md", note: "" },
		);
		expect(out.values).toEqual({ count: 3, paths: ["a.md", "b.md", "c.md"] });
		expect(out.missing).toEqual(["Note"]);
	});
});
