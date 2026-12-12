import { describe, expect, test } from "bun:test";
import { type BoxDriver, type BoxSpec, type ExecHandle, runInBox } from "./driver.ts";

/** A command that prints `chunks` on stderr, one every `everyMs`, then keeps running (silent) until killed or `endAfterMs`. */
function fakeDriver(chunks: string[], everyMs: number, endAfterMs: number): { driver: BoxDriver; killed: () => boolean } {
	let killed = false;
	const driver = {
		exec(): ExecHandle {
			let finish: (code: number) => void = () => {};
			const exited = new Promise<number>((resolve) => (finish = resolve));
			let close: () => void = () => {};
			const stderr = new ReadableStream<Uint8Array>({
				start(controller) {
					close = () => {
						try {
							controller.close();
						} catch {}
					};
					chunks.forEach((chunk, i) => setTimeout(() => !killed && controller.enqueue(new TextEncoder().encode(chunk)), everyMs * (i + 1)));
				},
			});
			const end = (code: number) => {
				close();
				finish(code);
			};
			const timer = setTimeout(() => end(0), endAfterMs);
			return {
				stdout: new Response("").body!,
				stderr,
				exited,
				kill: () => {
					killed = true;
					clearTimeout(timer);
					end(143);
				},
			};
		},
	} as unknown as BoxDriver;
	return { driver, killed: () => killed };
}

const spec = { id: "ws-1" } as BoxSpec;

describe("runInBox idleMs", () => {
	test("a command that keeps printing runs past idleMs to its end", async () => {
		const { driver, killed } = fakeDriver(["Receiving objects:  10%\r", "Receiving objects:  50%\r", "Receiving objects: 100%\n"], 30, 110);
		const seen: string[] = [];
		const res = await runInBox(driver, spec, ["git", "clone"], { idleMs: 60, onStderr: (t) => seen.push(t) });
		expect(killed()).toBe(false);
		expect(res.code).toBe(0);
		expect(res.timedOut).toBeUndefined();
		expect(seen.length).toBe(3);
		expect(res.stderr).toContain("100%");
	});

	test("a command silent for idleMs is stopped, and said to have stalled", async () => {
		const { driver, killed } = fakeDriver(["Receiving objects:  10%\r"], 10, 5_000);
		const res = await runInBox(driver, spec, ["git", "clone"], { idleMs: 60, timeoutMs: 5_000 });
		expect(killed()).toBe(true);
		expect(res).toMatchObject({ code: 143, timedOut: true, stalled: true });
	});
});
