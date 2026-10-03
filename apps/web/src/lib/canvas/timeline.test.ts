// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { nextUndo, type TimelineCommit } from "./timeline.ts";

const at = (time: string) => Date.parse(`2026-10-03T${time}Z`);
const commit = (sha: string, author: string, time: string, message = sha): TimelineCommit => ({ sha, short: sha, message, author, date: `2026-10-03T${time}Z` });

describe("what Undo takes back next", () => {
	const since = at("10:00:00");
	// Newest first: an agent's edit after Alex's autosave, and history from before the canvas was opened.
	const commits = [commit("agent", "Agent", "10:05:00"), commit("auto", "Alex", "10:03:20"), commit("old", "Hannah", "09:30:00"), commit("root", "Alex", "09:00:00")];
	const base = { commits, me: "Alex", since, undone: new Set<string>() };

	test("this session's step when it is newer than any saved change", () => {
		expect(nextUndo({ ...base, localAt: at("10:06:00") })).toEqual({ kind: "local" });
	});

	test("a saved change by someone else that came after this session's newest step goes back to the commit before it", () => {
		const next = nextUndo({ ...base, localAt: at("10:03:00") });
		expect(next).toMatchObject({ kind: "git", commit: { sha: "agent" }, to: { sha: "auto" } });
	});

	test("this person's own autosaves in the session are their steps, never undone as commits", () => {
		expect(nextUndo({ ...base, localAt: at("10:03:00"), undone: new Set(["agent"]) })).toEqual({ kind: "local" });
	});

	test("with no steps left, Undo goes on into the saved history from before the session", () => {
		const next = nextUndo({ ...base, localAt: null, undone: new Set(["agent"]) });
		expect(next).toMatchObject({ kind: "git", commit: { sha: "old" }, to: { sha: "root" } });
	});

	test("the first commit has nothing to go back to", () => {
		expect(nextUndo({ ...base, localAt: null, undone: new Set(["agent", "old"]) })).toBeNull();
	});

	test("Alex's commits from before the session are history like any other", () => {
		const earlier = [commit("mine", "Alex", "09:50:00"), commit("root", "Alex", "09:00:00")];
		expect(nextUndo({ ...base, commits: earlier, localAt: null })).toMatchObject({ kind: "git", commit: { sha: "mine" } });
	});
});
