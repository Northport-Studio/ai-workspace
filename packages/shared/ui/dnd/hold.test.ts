import { describe, expect, test } from "bun:test";
import { createHoldTracker } from "./hold.ts";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("createHoldTracker", () => {
	test("arms once after the hold, and re-entering does not restart it", async () => {
		const armed: string[] = [];
		const hold = createHoldTracker({ ms: 20, onarm: (id) => armed.push(id) });
		hold.over("a");
		await wait(10);
		hold.over("a");
		expect(hold.current).toEqual({ id: "a", armed: false });
		await wait(25);
		expect(hold.current).toEqual({ id: "a", armed: true });
		hold.over("a");
		await wait(30);
		expect(armed).toEqual(["a"]);
	});
	test("leaving or ending before the hold never arms", async () => {
		const armed: string[] = [];
		const hold = createHoldTracker({ ms: 15, onarm: (id) => armed.push(id) });
		hold.over("a");
		hold.leave("a");
		hold.over("b");
		hold.end();
		await wait(30);
		expect(armed).toEqual([]);
		expect(hold.current).toBeNull();
	});
	test("moving to another target restarts the hold there", async () => {
		const armed: string[] = [];
		const hold = createHoldTracker({ ms: 20, onarm: (id) => armed.push(id) });
		hold.over("a");
		await wait(10);
		hold.over("b");
		await wait(15);
		expect(armed).toEqual([]);
		await wait(15);
		expect(armed).toEqual(["b"]);
	});
});
