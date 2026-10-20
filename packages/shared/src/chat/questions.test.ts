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

	test("keeps the picture an option names, and only files of the workspace", () => {
		const options = [
			{ value: "Bold", image: "uploads/bold.png" },
			{ value: "Calm", preview: "prototypes/home/round-1/calm.html" },
			{ value: "Chart", image: "./uploads/chart.svg" },
			{ value: "Box path", preview: "~/workspace/proj/uploads/a.webp" },
			{ value: "Both", image: "uploads/both.jpg", preview: "uploads/both.html" },
			{ value: "Web", image: "https://evil.test/x.png" },
			{ value: "Climbs", image: "../secrets/a.png" },
			{ value: "Absolute", image: "/etc/a.png" },
			{ value: "Script", preview: "javascript:alert(1)" },
			{ value: "Not a picture", image: "uploads/notes.md" },
			"Plain",
		];
		const [q] = parseChatQuestions(fence(JSON.stringify([{ id: "q1", question: "Which direction?", type: "choice", options }])));
		expect(q!.options).toEqual(["Bold", "Calm", "Chart", "Box path", "Both", "Web", "Climbs", "Absolute", "Script", "Not a picture", "Plain"]);
		expect(q!.media).toEqual([
			{ option: "Bold", kind: "image", path: "uploads/bold.png" },
			{ option: "Calm", kind: "html", path: "prototypes/home/round-1/calm.html" },
			{ option: "Chart", kind: "svg", path: "./uploads/chart.svg" },
			{ option: "Box path", kind: "image", path: "~/workspace/proj/uploads/a.webp" },
			{ option: "Both", kind: "image", path: "uploads/both.jpg" },
		]);
	});

	test("a question without pictures has no media, and a repeated option is dropped", () => {
		const [q] = parseChatQuestions(fence(JSON.stringify([{ id: "q1", question: "Which?", type: "multi", options: ["a", { value: "a", image: "uploads/a.png" }, "b"] }])));
		expect(q).toEqual({ id: "q1", question: "Which?", type: "multi", options: ["a", "b"] });
	});

	test("a text question takes no pictures", () => {
		expect(parseChatQuestions(fence(JSON.stringify([{ id: "q1", question: "Why?", type: "text", options: [{ value: "x", image: "uploads/x.png" }] }])))).toEqual([{ id: "q1", question: "Why?", type: "text" }]);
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

describe("a question with a recommendation", () => {
	test("keeps the recommended option, its reason, reading links and its area; drops what does not hold", () => {
		const text = '```json chat-questions\n[{ "id": "scale-4", "question": "Ready for 100k users?", "type": "choice", "options": ["Plan for it", "Build for it now"], "recommended": "Plan for it", "why": "About 40 people today.", "area": "Scale", "progress": "Question 4 of 7 in Scale", "links": [{ "label": "Message storage", "url": "https://discord.com/blog/how-discord-stores-trillions-of-messages" }, { "label": "Not a link", "url": "javascript:alert(1)" }] }, { "id": "q2", "question": "Which?", "type": "choice", "options": ["a", "b"], "recommended": "c" }]\n```';
		const [first, second] = parseChatQuestions(text);
		expect(first).toEqual({ id: "scale-4", question: "Ready for 100k users?", type: "choice", options: ["Plan for it", "Build for it now"], recommended: "Plan for it", why: "About 40 people today.", area: "Scale", progress: "Question 4 of 7 in Scale", links: [{ label: "Message storage", url: "https://discord.com/blog/how-discord-stores-trillions-of-messages" }] });
		// A recommendation that is not one of the options is left out.
		expect(second!.recommended).toBeUndefined();
	});
});
