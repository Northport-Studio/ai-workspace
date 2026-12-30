// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Item } from "@yard/shared/contract";
import { ItemRepos, type ItemReposDeps, type RepoChoice } from "./item-repos.svelte.ts";

const base = { id: "i1", key: "ACME-7", projectId: "p1", repoIds: [] as string[], containerId: null as string | null } as unknown as Item;

function setup(start: Partial<Item> = {}, fail: { save?: { code: string; message: string } } = {}) {
	let current = { ...base, ...start } as Item;
	const calls: string[] = [];
	const toasts: string[] = [];
	const mounted: RepoChoice[] = [
		{ id: "rep_site", fullName: "acme/site", slug: "site" },
		{ id: "rep_docs", fullName: "acme/docs", slug: "docs" },
	];
	const deps: ItemReposDeps = {
		async mounted(project) {
			calls.push(`mounted ${project}`);
			return mounted;
		},
		async create(org, project, name) {
			calls.push(`create ${org} ${project} ${name}`);
			return { id: "rep_new", fullName: `acme/${name}`, slug: name };
		},
		async save(id, repoIds) {
			calls.push(`save ${id} ${repoIds.join(",")}`);
			if (fail.save) throw Object.assign(new Error(fail.save.message), { code: fail.save.code });
			return { ...current, repoIds };
		},
		toast: (text) => void toasts.push(text),
	};
	const repos = new ItemRepos(deps, () => current, (next) => (current = next));
	return { repos, calls, toasts, item: () => current };
}

describe("an item's own repositories", () => {
	test("it lists the project's repositories and picks them in turn; picking one again puts it back", async () => {
		const { repos, calls, item } = setup();
		expect(repos.label).toBe("No repository");
		await repos.load();
		expect(repos.choices.map((c) => c.fullName)).toEqual(["acme/site", "acme/docs"]);
		expect(await repos.toggle("rep_docs")).toBe(true);
		expect(item().repoIds).toEqual(["rep_docs"]);
		await repos.toggle("rep_site");
		expect(item().repoIds).toEqual(["rep_docs", "rep_site"]);
		await repos.toggle("rep_docs");
		expect(item().repoIds).toEqual(["rep_site"]);
		expect(calls).toEqual(["mounted p1", "save i1 rep_docs", "save i1 rep_docs,rep_site", "save i1 rep_site"]);
	});

	test("New repository makes it in the project and picks it with the others", async () => {
		const { repos, calls, item } = setup({ repoIds: ["rep_site"] });
		await repos.load();
		expect(await repos.create("org_1", "  thumbs  ")).toBe(true);
		expect(calls.slice(1)).toEqual(["create org_1 p1 thumbs", "save i1 rep_site,rep_new"]);
		expect(item().repoIds).toEqual(["rep_site", "rep_new"]);
		expect(repos.choices.map((c) => c.id)).toContain("rep_new");
		expect(await repos.create("org_1", "   ")).toBe(false);
	});

	test("once the box is made the choice is fixed: nothing is saved", async () => {
		const { repos, calls } = setup({ repoIds: ["rep_site"], containerId: "ctr_1" });
		await repos.load();
		expect(repos.fixed).toBe(true);
		expect(repos.label).toBe("acme/site");
		expect(await repos.toggle("rep_docs")).toBe(false);
		expect(await repos.create("org_1", "other")).toBe(false);
		expect(calls).toEqual(["mounted p1"]);
	});

	test("a refusal from the API is said, and the item keeps what it had", async () => {
		const { repos, toasts, item } = setup({}, { save: { code: "item_started", message: "started" } });
		expect(await repos.toggle("rep_site")).toBe(false);
		expect(item().repoIds).toEqual([]);
		expect(repos.error).toBe("Its box is made already: the repositories it has stay.");
		expect(toasts).toHaveLength(1);
	});
});
