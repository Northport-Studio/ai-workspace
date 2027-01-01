// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ProjectContext } from "@yard/web/lib/project/project-context.svelte.ts";
import { StudioState } from "./studio.svelte.ts";

/** Asking reads nothing of the project: a bare one will do. */
const session = { project: { id: "ws_1", name: "Yard" }, canEdit: true, runs: [] } as unknown as ProjectContext;

const studio = () => {
	const drafts: string[] = [];
	const state = new StudioState(session, "studio", { draft: (text) => drafts.push(text) });
	return { state, drafts };
};

describe("asking the Studio agent", () => {
	test("ask puts the prompt on Ask's composer and closes the suggestions", () => {
		const { state, drafts } = studio();
		state.toggleSuggestions(true);
		state.ask("Add “Docs” to the next devlog");
		expect(drafts).toEqual(["Add “Docs” to the next devlog"]);
		expect(state.suggestionsOpen).toBe(false);
	});

	test("a picked suggestion puts its prompt on the composer and closes the suggestions", () => {
		const { state, drafts } = studio();
		state.toggleSuggestions(true);
		state.useSuggestion({ id: "s1", label: "Cut a teaser", prompt: "Cut a 15s teaser from the newest clips" });
		expect(drafts).toEqual(["Cut a 15s teaser from the newest clips"]);
		expect(state.suggestionsOpen).toBe(false);
	});

	test("without a draft, asking still closes the suggestions", () => {
		const state = new StudioState(session, "studio");
		state.toggleSuggestions(true);
		state.ask("Hello");
		expect(state.suggestionsOpen).toBe(false);
	});
});
