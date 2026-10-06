/**
 * Prompts from references build exactly what the API built before prompts moved to shared code (the golden file was
 * recorded from that code, and changes to the prompt's wording since are recorded into it). A private runner builds
 * with the same `assemblePrompt` from its own documents and chat files (`apps/runner/src/chat/private-turn.ts`);
 * `apps/runner/src/private-chat.test.ts` checks what it is told on a real turn.
 */
import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { promptFixtures } from "./__fixtures__/prompt-fixtures.ts";
import golden from "./__fixtures__/prompts.golden.json";
import { assemblePrompt, type PromptRefs } from "./turn-prompt.ts";

/** The references a fixture's turn is sent with. */
export function refsOf(f: ReturnType<typeof promptFixtures>[number]): PromptRefs {
	return {
		mode: f.mode,
		workspaceName: f.workspaceName,
		docId: f.docId,
		places: f.places,
		container: f.container ? { slug: f.container.slug, title: f.container.title, status: f.container.status, autoPush: f.container.autoPush, autoOpenPr: f.container.autoOpenPr } : undefined,
		repos: f.repos,
		sheet: f.sheet ? { name: f.sheet.name, dir: f.sheet.prefix } : undefined,
		contextBlockIds: f.contextBlockIds,
		attachments: f.attachments,
		sender: f.sender,
		resumes: f.resumes,
	};
}

describe("prompts from references", () => {
	for (const f of promptFixtures()) {
		test(f.name, () => {
			const docs = new Map(Object.entries(f.docs).map(([id, state]) => {
				const doc = new Y.Doc();
				Y.applyUpdate(doc, state);
				return [id, doc] as const;
			}));
			const { prompt } = assemblePrompt(refsOf(f), {
				doc: (id) => docs.get(id) ?? null,
				instructions: f.container?.instructions ?? "",
				history: f.history.map((m) => ({ role: m.role, who: m.who ?? null, text: m.text, git: m.git })),
				message: f.message,
			});
			expect(prompt).toBe((golden as Record<string, string>)[f.name]!);
		});
	}
});
