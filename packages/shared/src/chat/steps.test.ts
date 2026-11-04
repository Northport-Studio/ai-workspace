import { describe, expect, test } from "bun:test";
import { parseChatFindings, parseChatSteps } from "./steps.ts";

const fence = (name: string, body: string) => `Here it is.\n\n\`\`\`json ${name}\n${body}\n\`\`\`\n`;

describe("chat-steps", () => {
	test("reads steps, in a bare array or under a key", () => {
		const steps = [{ id: "s1", title: "Migrate", task: "Write it", rule: "Code" }, { id: "s2", title: "Review", task: "Check it", agent: "Codex", after: ["s1"] }];
		expect(parseChatSteps(fence("chat-steps", JSON.stringify(steps)))).toEqual(steps);
		expect(parseChatSteps(fence("chat-steps", JSON.stringify({ steps })))).toEqual(steps);
	});

	test("`after` names only earlier steps, so nothing can wait for itself in a cycle", () => {
		const got = parseChatSteps(fence("chat-steps", JSON.stringify([{ id: "a", task: "x", after: ["b"] }, { id: "b", task: "y", after: ["a", "b", "nope"] }])));
		expect(got.map((s) => s.after)).toEqual([undefined, ["a"]]);
	});

	test("malformed input gives what can be read, never a throw", () => {
		expect(parseChatSteps("no fence")).toEqual([]);
		expect(parseChatSteps(fence("chat-steps", "{ not json"))).toEqual([]);
		const got = parseChatSteps(fence("chat-steps", JSON.stringify([null, 3, {}, { title: "Only a title" }, { id: "../x y", task: "t" }, { id: "../x y", task: "again" }])));
		expect(got).toEqual([{ id: "s1", title: "Only a title", task: "Only a title" }, { id: "---x-y", title: "t", task: "t" }]);
	});
});

describe("chat-findings", () => {
	test("reads who found what with a verdict; an unknown verdict is unsure", () => {
		const got = parseChatFindings(fence("chat-findings", JSON.stringify([{ finding: "Drops the key", by: "Codex", verdict: "confirmed", path: "src/a.ts", line: 12 }, { finding: "Maybe racy", verdict: "probably" }, { by: "nobody" }, { finding: "bad line", line: -1 }])));
		expect(got).toEqual([{ finding: "Drops the key", by: "Codex", verdict: "confirmed", path: "src/a.ts", line: 12 }, { finding: "Maybe racy", verdict: "unsure" }, { finding: "bad line", verdict: "unsure" }]);
		expect(parseChatFindings(fence("chat-steps", "[]"))).toEqual([]);
	});
});
