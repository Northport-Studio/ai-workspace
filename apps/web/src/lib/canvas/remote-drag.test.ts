// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Point } from "./geometry.ts";
import type { CanvasPerson } from "./host.ts";
import { remoteDragTargets } from "./remote-drag.ts";

const person = (socketId: string, drag: CanvasPerson["drag"]): CanvasPerson => ({ socketId, userId: `u-${socketId}`, name: "Noor", cursor: null, selection: [], drag });

describe("where other people's dragged blocks are shown", () => {
	test("each dragged block is offset from where it was when the drag started", () => {
		const stored = new Map<string, Point>([
			["a", { x: 0, y: 0 }],
			["b", { x: 100, y: 50 }],
		]);
		const origins = new Map<string, Point>();
		const targets = remoteDragTargets([person("s1", { ids: ["a", "b"], dx: 30, dy: -10 })], (id) => stored.get(id) ?? null, origins);
		expect(targets).toEqual(
			new Map([
				["a", { x: 30, y: -10 }],
				["b", { x: 130, y: 40 }],
			]),
		);
	});

	test("the dropped position arriving before the drag is cleared does not move the block twice", () => {
		const stored = new Map<string, Point>([["a", { x: 0, y: 0 }]]);
		const origins = new Map<string, Point>();
		const people = [person("s1", { ids: ["a"], dx: 200, dy: 80 })];
		remoteDragTargets(people, (id) => stored.get(id) ?? null, origins);
		// The document now has the drop, the drag is still announced.
		stored.set("a", { x: 200, y: 80 });
		expect(remoteDragTargets(people, (id) => stored.get(id) ?? null, origins).get("a")).toEqual({ x: 200, y: 80 });
	});

	test("a drag that ends or leaves is forgotten, and blocks that are not on the canvas are skipped", () => {
		const origins = new Map<string, Point>();
		const at = (id: string) => (id === "a" ? { x: 10, y: 10 } : null);
		const targets = remoteDragTargets([person("s1", { ids: ["a", "nested"], dx: 5, dy: 5 }), person("s2", null), person("s3", { ids: ["a"], dx: 0, dy: 0 })], at, origins);
		expect([...targets.keys()]).toEqual(["a"]);
		expect(origins.size).toBe(1);
		expect(remoteDragTargets([], at, origins).size).toBe(0);
		expect(origins.size).toBe(0);
	});
});
