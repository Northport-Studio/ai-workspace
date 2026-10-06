import { describe, expect, test } from "bun:test";
import { formatAnswers, parseChatQuestions, stripChatQuestions } from "./questions.ts";

const fence = (body: string) => `I need one thing.\n\n\`\`\`json chat-questions\n${body}\n\`\`\``;

describe("chat questions", () => {
	test("reads a bare array and the envelope form", () => {
		const q = [{ id: "q1", question: "Which table?", type: "choice", options: ["users", { value: "accounts" }] }];
		expect(parseChatQuestions(fence(JSON.stringify(q)))).toEqual([{ id: "q1", question: "Which table?", type: "choice", options: ["users", "accounts"] }]);
		expect(parseChatQuestions(fence(JSON.stringify({ questions: [{ id: "a", question: "Why?", type: "text" }] })))).toEqual([{ id: "a", question: "Why?", type: "text" }]);
	});

	test("drops malformed entries instead of failing", () => {
		expect(parseChatQuestions(fence("not json"))).toEqual([]);
		expect(parseChatQuestions(fence(JSON.stringify([{ id: "", question: "x", type: "text" }, { id: "b", question: "Pick", type: "choice", options: [] }, 4])))).toEqual([]);
		expect(parseChatQuestions("no fence, just the word chat-questions")).toEqual([]);
	});

	test("strips the fence for display and formats the answers", () => {
		expect(stripChatQuestions(fence("[]"))).toBe("I need one thing.");
		const questions = parseChatQuestions(fence(JSON.stringify([{ id: "q1", question: "Which?", type: "multi", options: ["a", "b"] }, { id: "q2", question: "Why?", type: "text" }])));
		expect(formatAnswers(questions, { q1: ["a", "b"] })).toBe("**Which?**\na, b\n\n**Why?**\n(no answer)");
	});

	test("adds a note after the answers, and nothing for an empty one", () => {
		const questions = parseChatQuestions(fence(JSON.stringify([{ id: "q1", question: "Which?", type: "choice", options: ["a", "b"] }])));
		expect(formatAnswers(questions, { q1: "a" }, "")).toBe("**Which?**\na");
		expect(formatAnswers(questions, { q1: "a" }, "  \n\t ")).toBe("**Which?**\na");
		expect(formatAnswers(questions, { q1: "a" }, "Keep the old table.\nIt is still read.")).toBe("**Which?**\na\n\n**Anything else**\nKeep the old table.\nIt is still read.");
		expect(formatAnswers(questions, {}, " Only this ")).toBe("**Which?**\n(no answer)\n\n**Anything else**\nOnly this");
	});
});
