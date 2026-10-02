import { describe, expect, test } from "bun:test";
import { newId, randomToken, sha256Hex } from "./ids.ts";
import { BinaryKind, decodeBinaryFrame, encodeBinaryFrame, LinkMessage } from "./protocol/index.ts";
import { effectiveWorkspaceRole } from "./roles.ts";
import { containerBranch, isValidContainerSlug, slugify, titleFromInstructions } from "./slug.ts";

describe("ids", () => {
	test("ids are prefixed and unique", () => {
		const a = newId("ws");
		expect(a).toMatch(/^ws_[0-9a-z]{26}$/);
		expect(newId("ws")).not.toBe(a);
	});
	test("tokens are url-safe and hash deterministically", async () => {
		expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
	});
});

describe("slugs", () => {
	test("match the design's rules", () => {
		expect(slugify("Add bulk select to the asset grid!")).toBe("add-bulk-select-to-the-asset");
		expect(containerBranch("billing-banner-copy")).toBe("ctr/billing-banner-copy");
		expect(titleFromInstructions("Rewrite the banner. Keep it calm.")).toBe("Rewrite the banner");
		expect(titleFromInstructions("   ")).toBe("New task");
	});
	test("reserved and malformed container slugs are rejected", () => {
		for (const bad of ["canvas", "repos", "uploads", "contexts", "workspace", ".horus", "-x", "", "a/b", "A"]) {
			expect(isValidContainerSlug(bad)).toBe(false);
		}
		expect(isValidContainerSlug("billing-banner")).toBe(true);
	});
});

describe("workspace roles", () => {
	test("org admins own, explicit membership wins, then org-wide access", () => {
		expect(effectiveWorkspaceRole({ orgRole: null, memberRole: "editor", orgAccess: "edit" })).toBeNull();
		expect(effectiveWorkspaceRole({ orgRole: "admin", memberRole: "viewer", orgAccess: "none" })).toBe("owner");
		expect(effectiveWorkspaceRole({ orgRole: "member", memberRole: "viewer", orgAccess: "edit" })).toBe("viewer");
		expect(effectiveWorkspaceRole({ orgRole: "member", memberRole: null, orgAccess: "view" })).toBe("viewer");
		expect(effectiveWorkspaceRole({ orgRole: "member", memberRole: null, orgAccess: "none" })).toBeNull();
	});
});

describe("protocols", () => {
	test("binary doc frames round-trip", () => {
		const payload = new Uint8Array([1, 2, 3, 250]);
		const frame = encodeBinaryFrame(BinaryKind.sync, "note:blk_abc", payload);
		expect(decodeBinaryFrame(frame)).toEqual({ kind: 0, docId: "note:blk_abc", payload });
	});
	test("link frames are validated", () => {
		expect(LinkMessage.safeParse({ type: "rpc.req", id: "1", method: "runner.info", params: {} }).success).toBe(true);
		expect(LinkMessage.safeParse({ type: "rpc.req", method: "x" }).success).toBe(false);
		expect(LinkMessage.safeParse({ type: "nope" }).success).toBe(false);
	});
});
