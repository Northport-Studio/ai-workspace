import { describe, expect, test } from "bun:test";
import { parseChatActions, stripChatActions } from "./actions.ts";

describe("chat actions", () => {
	test("feedback and connect offers are read from the fence; anything else is dropped", () => {
		const reply = 'I cannot generate video here.\n\n```json chat-actions\n[{"kind":"feedback","title":"Video generation","summary":"Make short clips from a prompt"},{"kind":"connect","target":"integration","integration":"luma","label":"Connect Luma"},{"kind":"launch-rockets"},{"kind":"connect","target":"nowhere","label":"x"}]\n```';
		expect(parseChatActions(reply)).toEqual([
			{ kind: "feedback", title: "Video generation", summary: "Make short clips from a prompt" },
			{ kind: "connect", target: "integration", integration: "luma", label: "Connect Luma" },
		]);
		expect(stripChatActions(reply)).toBe("I cannot generate video here.");
		expect(parseChatActions("```json chat-actions\nnot json\n```")).toEqual([]);
		expect(parseChatActions("no fence at all")).toEqual([]);
	});

	test("a spec offer keeps what it names; one without instructions is dropped", () => {
		const reply =
			'That needs a project.\n\n```json chat-actions\n[{"kind":"spec","title":"Add the Yard logo","instructions":"Put the logo in assets/","blocks":["b1"],"repos":["ai-workspace"],"files":["uploads/yard-logo.png"]},{"kind":"spec","title":"x"},{"kind":"spec","title":"Bare","instructions":"Just do it"}]\n```';
		expect(parseChatActions(reply)).toEqual([
			{ kind: "spec", title: "Add the Yard logo", instructions: "Put the logo in assets/", blocks: ["b1"], repos: ["ai-workspace"], files: ["uploads/yard-logo.png"] },
			{ kind: "spec", title: "Bare", instructions: "Just do it", blocks: [], repos: [], files: [] },
		]);
	});

	test("a configure offer and environment feedback are kept; malformed ones are dropped", () => {
		const reply =
			'The box has no GPU.\n\n```json chat-actions\n[{"kind":"configure","target":"workspace-runner","label":"Turn on the GPU","text":"Use the runner\'s GPU in the Runner settings."},{"kind":"feedback","area":"environment","title":"ffmpeg is missing","summary":"ffmpeg: command not found"},{"kind":"configure","target":"runner-host","label":"x","text":"y"},{"kind":"configure","target":"workspace-resources","label":"More memory"},{"kind":"feedback","area":"docker","title":"x","summary":"y"}]\n```';
		expect(parseChatActions(reply)).toEqual([
			{ kind: "configure", target: "workspace-runner", label: "Turn on the GPU", text: "Use the runner's GPU in the Runner settings." },
			{ kind: "feedback", area: "environment", title: "ffmpeg is missing", summary: "ffmpeg: command not found" },
		]);
	});
});
