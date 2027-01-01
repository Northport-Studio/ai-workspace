// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { DuplicateProjectBody, DuplicateProjectResult } from "@yard/shared/contract";
import { DuplicateProject, type DuplicateClient } from "./duplicate.svelte.ts";

const source = { id: "ws_1", name: "Shed", key: "SHED" };

function result(): DuplicateProjectResult {
	return {
		project: { id: "ws_2", orgId: "o1", slug: "shed-copy", name: "Shed copy", key: "SC", colour: "blue", itemSeq: 0, migrationState: "live", createdAt: "2026-12-30T00:00:00.000Z" },
		parts: ["items"],
		templateId: null,
		repos: [],
		grants: { machines: 0, agentAccounts: 0, secrets: 0 },
		items: 0,
		sourceId: "ws_1",
		views: 2,
	};
}

function client(fail?: Error): DuplicateClient & { sent: { project: string; body: DuplicateProjectBody }[] } {
	const sent: { project: string; body: DuplicateProjectBody }[] = [];
	return {
		sent,
		duplicate: async (project, body) => {
			sent.push({ project, body });
			if (fail) throw fail;
			return result();
		},
	};
}

describe("DuplicateProject", () => {
	test("starts as '<name> copy' with no key and no items, and sends what was typed", async () => {
		const c = client();
		const flow = new DuplicateProject(source, c);
		expect(flow.name).toBe("Shed copy");
		expect(flow.canSubmit).toBe(true);
		expect((await flow.submit())?.project.id).toBe("ws_2");
		expect(c.sent).toEqual([{ project: "ws_1", body: { name: "Shed copy", items: false } }]);

		flow.setName("  Harbour  ");
		flow.setKey("hbr");
		flow.setItems(true);
		await flow.submit();
		expect(c.sent[1]!.body).toEqual({ name: "Harbour", key: "HBR", items: true });
	});

	test("a bad key, the source's own key or an empty name cannot be sent", () => {
		const flow = new DuplicateProject(source, client());
		flow.setKey("1x");
		expect(flow.keyError).toBeTruthy();
		expect(flow.canSubmit).toBe(false);
		flow.setKey("SHED");
		expect(flow.keyError).toContain("taken");
		flow.setKey("");
		flow.setName(" ");
		expect(flow.canSubmit).toBe(false);
	});

	test("a refusal shows its message and the free key it names", async () => {
		const flow = new DuplicateProject(source, client(new Error("The key HBR is taken; HBR2 is free.")));
		flow.setKey("HBR");
		expect(await flow.submit()).toBeNull();
		expect(flow.error).toContain("taken");
		expect(flow.suggested).toBe("HBR2");
		flow.useSuggested();
		expect(flow.key).toBe("HBR2");
		expect(flow.busy).toBe(false);
	});
});
