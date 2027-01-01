// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { AutomationSummary } from "@yard/shared/contract";
import { AutomationButtons, paletteButtons, runFormHref } from "./automation-buttons.svelte.ts";

const auto = (id: string, over: Partial<AutomationSummary> = {}): AutomationSummary =>
	({ id, title: `Auto ${id}`, slug: id, indexed: true, draft: false, inputs: [], button: { label: `Go ${id}`, palette: true }, ...over }) as unknown as AutomationSummary;

describe("automation buttons in ⌘K", () => {
	test("only indexed, published automations that ask for a palette button", () => {
		const list = [auto("a"), auto("b", { draft: true }), auto("c", { indexed: false }), auto("d", { button: null } as never)];
		expect(paletteButtons(list).map((a) => a.id)).toEqual(["a"]);
	});

	test("one with no inputs runs; one with inputs opens its form on the Automations page", async () => {
		const ran: string[] = [];
		const went: string[] = [];
		const told: string[] = [];
		const buttons = new AutomationButtons({
			project: () => "ws_1",
			automationsHref: () => "/north/ACME/automations",
			goto: (href) => went.push(href),
			notify: (text) => told.push(text),
			client: {
				list: async () => ({ automations: [auto("a"), auto("b", { inputs: [{ name: "x", type: "text" }] as never })] }) as never,
				run: async (id) => (ran.push(id), {}) as never,
			},
		});
		await buttons.load();
		expect(buttons.commands.map((c) => c.title)).toEqual(["Run Go a", "Run Go b…"]);
		await buttons.run(buttons.buttons[0]!);
		await buttons.run(buttons.buttons[1]!);
		expect(ran).toEqual(["a"]);
		expect(told).toEqual(["Running Auto a"]);
		expect(went).toEqual(["/north/ACME/automations?run=b"]);
	});

	test("no project, no buttons", async () => {
		const buttons = new AutomationButtons({ project: () => null, automationsHref: () => null, goto: () => {}, notify: () => {}, client: { list: async () => ({ automations: [auto("a")] }) as never, run: async () => ({}) as never } });
		await buttons.load();
		expect(buttons.commands).toEqual([]);
		expect(runFormHref("/n/K/automations?tab=health", "z")).toBe("/n/K/automations?tab=health&run=z");
	});
});
