// @ts-expect-error The web app's TypeScript program does not load bun's types; bun runs this file.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import { reposOfStart, ticketNames, workRefOfKey } from "./frame-ticket.svelte.ts";

describe("Start work's chips (yard.start)", () => {
	test("are named from the ticket as the app reads it: its title, its doc, what is attached and its repositories", () => {
		const names = ticketNames("tsk_1", {
			Title: { data: { text: "Rename assets in bulk" } },
			Doc: { data: { id: "doc_9" } },
			Attached: { data: { items: [{ ref: "feedback:fbe_1", label: "Renaming one by one is slow" }, { ref: "url:https://example.com/a", label: "example.com/a" }] } },
			Repos: { data: { items: [{ id: "rep_1", name: "web" }] } },
		});
		expect(workRefOfKey("task:tsk_1", names.get("task:tsk_1"))).toEqual({ kind: "entity", id: "task:tsk_1", label: "Rename assets in bulk" });
		expect(workRefOfKey("doc:doc_9", names.get("doc:doc_9"))?.label).toBe("Description");
		expect(workRefOfKey("feedback:fbe_1", names.get("feedback:fbe_1"))?.label).toBe("Renaming one by one is slow");
		expect(names.get("url:https://example.com/a")).toBe("example.com/a");
		expect(names.get("repo:rep_1")).toBe("web");
	});

	test("a key the ticket does not name keeps its id, or a file its name", () => {
		expect(workRefOfKey("feedback:fbe_2")?.label).toBe("fbe_2");
		expect(workRefOfKey("file:uploads/ab12cd34-tags.csv")?.label).toBe("ab12cd34-tags.csv");
		expect(ticketNames("tsk_1", {}).size).toBe(0);
	});
});

describe("A ticket's repositories at Start work", () => {
	const repos = [
		{ id: "rep_1", slug: "web", fullName: "acme/web" },
		{ id: "rep_2", slug: "api", fullName: "acme/api" },
		{ id: "rep_3", slug: "docs", fullName: "acme/docs" },
		{ id: "rep_4", slug: "web-legacy", fullName: "acme/web-legacy" },
	];

	test("one picked on the ticket is a repository chip, a file of one stays a thing read", () => {
		expect(workRefOfKey("repo:rep_1", "web")).toEqual({ kind: "repo", id: "rep_1", repoId: "rep_1", label: "web" });
		expect(workRefOfKey("repo:rep_1@src/a.ts")?.kind).toBe("entity");
	});

	test("none picked: the ones its words or its files name are chips, the others offered", () => {
		const found = reposOfStart("Rename assets in bulk\n\nThe web upload page and acme/api's rename route.", ["task:tsk_1", "repo:rep_3@README.md"], repos);
		expect(found.named.map((r) => r.id)).toEqual(["rep_1", "rep_2", "rep_3"]);
		expect(found.named[0]).toEqual({ kind: "repo", id: "rep_1", repoId: "rep_1", label: "web" });
		expect(found.others.map((r) => r.id)).toEqual(["rep_4"]);
	});

	test("a name is a whole word: 'web' is not 'web-legacy' nor 'webhooks'; nothing named offers them all", () => {
		expect(reposOfStart("Fix the webhooks", [], repos).named).toEqual([]);
		expect(reposOfStart("Port web-legacy", [], repos).named.map((r) => r.id)).toEqual(["rep_4"]);
		expect(reposOfStart("Something", [], repos).others).toHaveLength(4);
	});
});
