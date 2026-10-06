import { describe, expect, test } from "bun:test";
import { dataDirNotShared, mountOf, mountPoints } from "./data-dir-mount.ts";

// A runner container as the compose file makes it: the root is overlay, /var/lib/yard is a bind mount from the host.
const mountinfo = [
	"612 520 0:52 / / rw,relatime master:301 - overlay overlay rw,lowerdir=/var/lib/docker/overlay2/l/A",
	"613 612 0:55 / /proc rw,nosuid,nodev,noexec,relatime - proc proc rw",
	"620 612 8:1 /var/lib/yard /var/lib/yard rw,relatime - ext4 /dev/sda1 rw",
	"621 612 8:1 /var/lib/docker/containers/abc/hostname /etc/hostname rw,relatime - ext4 /dev/sda1 rw",
	"622 612 0:26 /docker.sock /run/docker.sock rw,nosuid,nodev,noexec,relatime - tmpfs tmpfs rw",
	"623 612 8:1 /srv/with\\040space /srv/with\\040space rw - ext4 /dev/sda1 rw",
].join("\n");

describe("whether the data directory is on a volume the host shares", () => {
	test("mount points are read from mountinfo, escapes undone", () => {
		expect(mountPoints(mountinfo)).toContain("/var/lib/yard");
		expect(mountPoints(mountinfo)).toContain("/srv/with space");
	});

	test("a path belongs to the longest mount point containing it, never to a sibling with the same prefix", () => {
		const points = mountPoints(mountinfo);
		expect(mountOf("/var/lib/yard", points)).toBe("/var/lib/yard");
		expect(mountOf("/var/lib/yard/runner-2", points)).toBe("/var/lib/yard");
		expect(mountOf("/var/lib/yard-overiit", points)).toBe("/");
	});

	test("a data directory under the volume is fine; one beside it is flagged with the fix", () => {
		expect(dataDirNotShared("/var/lib/yard", mountinfo)).toBeNull();
		expect(dataDirNotShared("/var/lib/yard/nps", mountinfo)).toBeNull();
		const problem = dataDirNotShared("/var/lib/yard-overiit", mountinfo);
		expect(problem).toContain("/var/lib/yard-overiit");
		expect(problem).toContain("RUNNER_DATA_DIR");
	});
});
