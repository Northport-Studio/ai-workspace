import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";

/**
 * `yard pg` and `yard redis` (`docker/box/yard.ts`) start a server that belongs to the box, not to the turn that ran
 * them: it must not carry the turn's `YARD_TURN` / `YARD_BOX` tags, or `yard-procs.sh` lists it as that turn's
 * background work and the chat stays "working" for as long as the database runs. Needs the box's Postgres and Redis
 * binaries; each case is skipped without them.
 */
const yard = join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts");
const root = mkdtempSync(join(tmpdir(), "yard-box-db-"));
const env = { ...process.env, YARD_PG_DIR: join(root, "pg"), YARD_REDIS_DIR: join(root, "redis"), YARD_CONTAINER: "dbtest", YARD_TURN: "evc_dbtest", YARD_BOX: "ctr-dbtest" };
const cli = (...argv: string[]) => {
	const r = Bun.spawnSync(["bun", yard, ...argv], { env, stdout: "pipe", stderr: "pipe" });
	return { code: r.exitCode, out: `${r.stdout}${r.stderr}` };
};
const environ = (pid: number) => readFileSync(`/proc/${pid}/environ`, "utf8").split("\0");
const hasPg = existsSync("/usr/lib/postgresql") || !!process.env.YARD_PG_BIN;
const hasRedis = Bun.spawnSync(["sh", "-c", "command -v redis-server"]).exitCode === 0;

afterAll(() => {
	cli("pg", "stop");
	cli("redis", "stop");
	rmSync(root, { recursive: true, force: true });
});

describe("a database server in the box", () => {
	test.skipIf(!hasPg)("yard pg start leaves the turn's tags off the server", () => {
		const started = cli("pg", "start");
		expect(started.code, started.out).toBe(0);
		const pid = Number(readFileSync(join(root, "pg", "dbtest", "data", "postmaster.pid"), "utf8").split("\n")[0]);
		const vars = environ(pid);
		expect(vars.some((v) => v.startsWith("YARD_TURN="))).toBe(false);
		expect(vars.some((v) => v.startsWith("YARD_BOX="))).toBe(false);
		expect(vars).toContain("YARD_CONTAINER=dbtest");
	}, 90_000);

	test.skipIf(!hasRedis)("yard redis start leaves the turn's tags off the server", () => {
		const started = cli("redis", "start");
		expect(started.code, started.out).toBe(0);
		const vars = environ(Number(readFileSync(join(root, "redis", "dbtest", "redis.pid"), "utf8").trim()));
		expect(vars.some((v) => v.startsWith("YARD_TURN="))).toBe(false);
		expect(vars.some((v) => v.startsWith("YARD_BOX="))).toBe(false);
	}, 30_000);
});
