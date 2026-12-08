/**
 * A test preload (`[test] preload` in an app's bunfig.toml): removes the directories `tempDir` made once the tests
 * are done, since `bun test` ends without the `exit` event that would.
 */
import { afterAll } from "bun:test";
import { removeTempDirs } from "./temp.ts";

afterAll(removeTempDirs);
