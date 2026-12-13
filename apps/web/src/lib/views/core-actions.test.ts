// @ts-expect-error The web app's TypeScript program does not load bun's types; bun runs this file.
import { describe, expect, test } from "bun:test";
import { registerCoreActions } from "./core-actions.ts";

describe("core actions a view may call", () => {
	test("the task actions the frame tools use are all registered, as writes", () => {
		const names = new Map<string, boolean>();
		registerCoreActions({ registerAction: (name: string, handler: { writes: boolean }) => names.set(name, handler.writes) } as never);
		for (const name of ["core.task.create", "core.task.set", "core.task.start", "core.task.attach", "core.task.detach", "core.project.reply"]) expect(names.get(name)).toBe(true);
	});
});
