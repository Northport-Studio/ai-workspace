import { describe, expect, test } from "bun:test";
import { boxExitedText } from "@yard/shared";
import type { BoxSpec } from "./driver.ts";
import { type BoxExited, BoxExitWatcher, parseDieEvent } from "./exits.ts";

const spec = { id: "ctr-ws_1-app", workspaceId: "ws_1", container: "app" } as BoxSpec;
/** `docker events --format '{{json .}}'` for a box's container ending, as Docker 27 prints it. */
const die = (exitCode: string, box = spec.id) => JSON.stringify({ status: "die", id: "4f1c", from: "yard-box:latest", Type: "container", Action: "die", Actor: { ID: "4f1c", Attributes: { exitCode, image: "yard-box:latest", name: `yard-${box}`, "yard.box": box } }, scope: "local", time: 1793700000, timeNano: 1793700000000000000 });

function watcher(options: { expected?: boolean; oomKilled?: string } = {}) {
	const events: BoxExited[] = [];
	const lost: string[] = [];
	const w = new BoxExitWatcher({
		exec: async () => ({ code: 0, stdout: `${options.oomKilled ?? "false"}\n`, stderr: "" }),
		specs: () => [spec],
		expected: () => !!options.expected,
		lost: (id) => void lost.push(id),
		turnIn: () => "evc_turn",
		emit: (e) => void events.push(e),
	});
	return { w, events, lost };
}

describe("a box's container ending", () => {
	test("Docker's die event names the box and its exit code; anything else is ignored", () => {
		expect(parseDieEvent(die("137"))).toEqual({ boxId: spec.id, exitCode: 137, at: new Date(1793700000 * 1000).toISOString() });
		expect(parseDieEvent(JSON.stringify({ Action: "oom", Actor: { Attributes: { "yard.box": spec.id } } }))).toBeNull();
		expect(parseDieEvent(JSON.stringify({ Action: "die", Actor: { Attributes: { name: "postgres" } } }))).toBeNull();
		expect(parseDieEvent("not json")).toBeNull();
	});

	test("without the runner asking, it is reported once, with the turn running there and Docker's OOMKilled", async () => {
		const { w, events, lost } = watcher({ oomKilled: "true" });
		await w.feed(die("137"));
		expect(events).toEqual([{ workspaceId: "ws_1", container: "app", at: new Date(1793700000 * 1000).toISOString(), exitCode: 137, oomKilled: true, turnId: "evc_turn" }]);
		expect(lost).toEqual([spec.id]);
		expect(boxExitedText(events[0]!)).toBe("The box stopped unexpectedly: the machine ran out of memory and the kernel ended it. Everything running in it ended; Yard starts it again when it is next needed.");
		expect(boxExitedText({ exitCode: 137, oomKilled: false })).toContain("its main process was killed (SIGKILL), not by Yard");
	});

	test("a box the runner stopped itself, or one it does not know, is no news", async () => {
		const stopped = watcher({ expected: true });
		await stopped.w.feed(die("0"));
		expect(stopped.events).toEqual([]);
		const other = watcher();
		await other.w.feed(die("137", "ctr-ws_2-other"));
		expect(other.events).toEqual([]);
	});
});
