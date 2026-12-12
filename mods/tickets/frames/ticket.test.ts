// The ticket page's plain functions (ticket.js), run without a page.
import { describe, expect, test } from "bun:test";
import "./ticket.js";

const page = (globalThis as unknown as { ticketsPageLogic: Record<string, (...args: unknown[]) => unknown> }).ticketsPageLogic;

describe("the ticket page", () => {
	test("Start work is written from the title, the description and one line per attached thing", () => {
		expect(page.startText!("Rate-limit the form", "## Why\nBots.\n", [{ kind: "feedback", label: "Spam gets through", ref: "feedback:fb_1" }, { kind: "url", label: "Limits", ref: "url:https://x.dev" }])).toBe(
			"Rate-limit the form\n\n## Why\nBots.\n\nContext:\n- Feedback: Spam gets through\n- Link: Limits",
		);
		expect(page.startText!("", "  ", [])).toBe("Untitled");
	});

	test("its chips are the ticket, its doc, what is attached and its repositories, each once", () => {
		expect(page.startRefs!("task:t_1", "doc_9", [{ ref: "doc:doc_9" }, { ref: "url:https://x.dev" }], [{ id: "rp_1", name: "web" }])).toEqual(["task:t_1", "doc:doc_9", "url:https://x.dev", "repo:rp_1"]);
		expect(page.startRefs!("t_1", null, [], undefined)).toEqual(["task:t_1"]);
	});

	test("only repositories are picked as repositories, at a ref or not", () => {
		expect(page.repoIdsOf!([{ ref: "repo:rp_1" }, { ref: "repo:rp_1@rp_1:branch:main" }, { ref: "doc:d_1" }, { ref: "repo:rp_2" }])).toEqual(["rp_1", "rp_2"]);
	});

	test("the page takes the app's items, files and links, and the address names a ticket", () => {
		expect(page.takesDrag!(["application/x-yard-item", "text/plain"])).toBe(true);
		expect(page.takesDrag!(["Files"])).toBe(true);
		expect(page.takesDrag!(["text/plain"])).toBe(false);
		expect(page.hashTicket!("#/T-52")).toBe("T-52");
		expect(page.hashTicket!("#/T-52x")).toBeNull();
		expect(page.hashTicket!("")).toBeNull();
	});
});
