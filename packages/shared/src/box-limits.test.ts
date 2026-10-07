import { describe, expect, test } from "bun:test";
import { boxSizeText, effectiveLimits, smallBox } from "./box-limits.ts";

describe("effectiveLimits", () => {
	test("a project's own value wins per field; /dev/shm defaults to 1 GB, at most half the memory", () => {
		expect(effectiveLimits({ cpus: 2, memoryMb: 4096, shmMb: null })).toEqual({ cpus: 2, memoryMb: 4096, shmMb: 1024 });
		expect(effectiveLimits({ cpus: 2, memoryMb: 1024, shmMb: null })).toEqual({ cpus: 2, memoryMb: 1024, shmMb: 512 });
		expect(effectiveLimits({ cpus: 2, memoryMb: 4096, shmMb: 256 }, { cpus: 8, memoryMb: null, shmMb: null })).toEqual({ cpus: 8, memoryMb: 4096, shmMb: 256 });
		expect(effectiveLimits({ cpus: null, memoryMb: null, shmMb: null }, { cpus: null, memoryMb: 16384, shmMb: 2048 })).toEqual({ cpus: null, memoryMb: 16384, shmMb: 2048 });
		expect(effectiveLimits(null)).toEqual({ cpus: null, memoryMb: null, shmMb: 1024 });
	});
});

describe("smallBox", () => {
	test("names the box's size when any part is under 8 GB, 4 CPUs or 512 MB /dev/shm", () => {
		expect(smallBox({ cpus: 2, memoryMb: 4096, shmMb: 64 })).toBe("4 GB memory, 2 CPUs and 64 MB /dev/shm");
		expect(smallBox({ cpus: 8, memoryMb: 16384, shmMb: 1024 })).toBeNull();
		expect(smallBox({ cpus: 8, memoryMb: 16384, shmMb: 256 })).toBe("16 GB memory, 8 CPUs and 256 MB /dev/shm");
		// No limit: the machine's size counts, and an unknown machine is not called small.
		expect(smallBox({ cpus: null, memoryMb: null, shmMb: 1024 })).toBeNull();
		expect(smallBox({ cpus: null, memoryMb: null, shmMb: 1024 }, { cpus: 2, memBytes: 4 * 1024 ** 3 })).toBe("4 GB memory, 2 CPUs and 1 GB /dev/shm");
		expect(boxSizeText({ cpus: 1, memoryMb: null, shmMb: 1024 })).toBe("1 CPU and 1 GB /dev/shm");
	});
});
