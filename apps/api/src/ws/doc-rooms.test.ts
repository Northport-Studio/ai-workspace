import { describe, expect, test } from "bun:test";
import { LinkCloseCode } from "@yard/shared/protocol";
import * as Y from "yjs";
import { RunnerCallError, type LinkRegistry } from "../lib/link-registry.ts";
import { DocRooms } from "./doc-rooms.ts";

/** A runner whose `doc.apply` always times out, and whose link was last heard from `quietMs` ago. */
function slowRunner(quietMs: number) {
	const applies: string[] = [];
	const drops: { reason: string; code?: number }[] = [];
	const empty = Buffer.from(Y.encodeStateAsUpdate(new Y.Doc())).toString("base64");
	const links = {
		isOnline: () => true,
		health: () => ({ rttMs: 5, quietMs, host: null }),
		drop: (_runnerId: string, reason: string, code?: number) => void drops.push({ reason, code }),
		call: async (_runnerId: string, method: string, params: { update?: string }) => {
			if (method === "doc.load") return { state: empty };
			applies.push(params.update!);
			throw new RunnerCallError("timeout", "timed out");
		},
	} as unknown as LinkRegistry;
	return { rooms: new DocRooms(links), applies, drops };
}

async function settled(rooms: DocRooms, docId: string, applies: string[]) {
	let seen = -1;
	while (seen !== applies.length) {
		seen = applies.length;
		await rooms.settle(docId);
		await Bun.sleep(5);
	}
}

describe("a doc write the runner does not answer in time", () => {
	test("a runner that still answers its pings keeps its link: the replica goes again, and only a runner that never takes it is dropped", async () => {
		const { rooms, applies, drops } = slowRunner(2_000);
		await rooms.edit("ws:ws_a", "run_1", (doc) => doc.getMap("m").set("a", 1));
		await settled(rooms, "ws:ws_a", applies);
		expect(applies).toHaveLength(4);
		// The retries carry the whole replica, the first write included.
		const replay = new Y.Doc();
		Y.applyUpdate(replay, Buffer.from(applies[3]!, "base64"));
		expect(replay.getMap("m").get("a")).toBe(1);
		expect(drops).toEqual([{ reason: "not answering", code: LinkCloseCode.notAnswering }]);
	});

	test("a runner silent for as long is dropped at once, with its own close code", async () => {
		const { rooms, applies, drops } = slowRunner(20_000);
		await rooms.edit("ws:ws_a", "run_1", (doc) => doc.getMap("m").set("a", 1));
		await settled(rooms, "ws:ws_a", applies);
		expect(applies).toHaveLength(1);
		expect(drops).toEqual([{ reason: "not answering", code: LinkCloseCode.notAnswering }]);
	});
});
