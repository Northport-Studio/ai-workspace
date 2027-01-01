// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { ShareHost, shareAudience, type ShareIO } from "./share.svelte.ts";

const info = (orgAccess: "edit" | "view" | "none") =>
	({ orgName: "Acme", orgAccess, members: [{ role: "owner" }, { role: "member" }, { role: null }] }) as never;

function host(io: Partial<ShareIO> = {}) {
	const copied: string[] = [];
	const notes: { text: string; tone?: string }[] = [];
	const share = new ShareHost(
		{ copy: async (text) => void copied.push(text), notify: (text, tone) => void notes.push({ text, tone }), here: () => "https://yard.test/here", orgName: () => "Acme" },
		{
			project: async () => info("view"),
			docLink: async () => ({ allowed: true, canManage: true, share: null }) as never,
			setDocLink: async (_ws, _doc, on) => ({ allowed: true, canManage: true, share: on ? { url: "https://yard.test/s/abc" } : null }) as never,
			...io,
		},
	);
	return { share, copied, notes };
}

describe("share", () => {
	test("audience says who can open it", () => {
		expect(shareAudience(info("edit"), "Recorder")).toEqual([
			{ id: "org", label: "Everyone in Acme", meta: "can edit", checked: true },
			{ id: "project", label: "People in Recorder", meta: "2 people", checked: false },
		]);
		expect(shareAudience(info("none"), "Recorder").map((a) => a.checked)).toEqual([false, true]);
	});

	test("provide sets the target and its cleanup takes it away, unless replaced", () => {
		const { share } = host();
		const off = share.provide({ noun: "doc", title: "Plan", projectId: "ws_1" });
		expect(share.noun).toBe("doc");
		const offOther = share.provide({ noun: "page", title: "Other", projectId: null });
		off();
		expect(share.target?.title).toBe("Other");
		offOther();
		expect(share.target).toBeNull();
	});

	test("opening loads the project's sharing and the doc's link; copy copies the page's link", async () => {
		const { share, copied, notes } = host();
		share.provide({ noun: "doc", title: "Plan", projectId: "ws_1", projectName: "Recorder", docId: "doc_1" });
		await share.toggle(null);
		expect(share.open).toBe(true);
		expect(share.audience[0]?.meta).toBe("can view");
		expect(share.canLink).toBe(true);
		await share.copy();
		expect(copied).toEqual(["https://yard.test/here"]);
		expect(notes[0]?.text).toBe("Copied link to Plan");
		expect(share.open).toBe(false);
	});

	test("the public link turns on (and is copied) and off", async () => {
		const { share, copied } = host();
		share.provide({ noun: "doc", title: "Plan", projectId: "ws_1", docId: "doc_1" });
		await share.load();
		await share.setLink(true);
		expect(share.linkOn).toBe(true);
		expect(copied).toEqual(["https://yard.test/s/abc"]);
		await share.setLink(false);
		expect(share.linkOn).toBe(false);
	});

	test("a failed load shows the error", async () => {
		const { share } = host({ project: async () => Promise.reject(new Error("offline")) });
		share.provide({ noun: "doc", title: "Plan", projectId: "ws_1" });
		await share.load();
		expect(share.error).toBeTruthy();
		expect(share.loading).toBe(false);
	});
});
