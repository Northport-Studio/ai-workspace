import { expect, test } from "bun:test";
import { removedBoxCall } from "./removed-box-ops.ts";

test("a removed yard goal command tells an older runner to update; anything else passes through", () => {
	for (const op of ["goal.phase", "goal.plan", "goal.design", "goal.stage.start", "goal.stage.done"]) expect(removedBoxCall({ request: { op } })?.code).toBe("runner_too_old");
	expect(removedBoxCall({ request: { op: "goal.show" } })).toBeNull();
	expect(removedBoxCall({ request: { op: "goal.project.add" } })).toBeNull();
	expect(removedBoxCall({})).toBeNull();
});
