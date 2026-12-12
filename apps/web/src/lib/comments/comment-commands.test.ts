// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { commentCommands } from "./comment-commands.ts";

describe("an answer box's / commands", () => {
	test("a screenshot where the screen can be captured, and resolve or reopen on a thread", () => {
		const done: string[] = [];
		const shot = () => done.push("shot");
		const onresolve = (resolved: boolean) => done.push(resolved ? "resolve" : "reopen");
		expect(commentCommands({}).map((c) => c.name)).toEqual([]);
		expect(commentCommands({ screenshot: shot }).map((c) => c.name)).toEqual(["screenshot"]);
		const open = commentCommands({ screenshot: shot, resolved: false, onresolve });
		expect(open.map((c) => c.name)).toEqual(["screenshot", "resolve"]);
		const closed = commentCommands({ resolved: true, onresolve });
		expect(closed.map((c) => c.name)).toEqual(["reopen"]);
		for (const c of [...open, ...closed]) c.run?.();
		expect(done).toEqual(["shot", "resolve", "reopen"]);
	});
});
