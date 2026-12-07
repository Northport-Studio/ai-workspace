import { describe, expect, test } from "bun:test";
import { dataDirNotShared, dataDirNotSharedOnHost, mountOf, mountPoints, ownContainerId } from "./data-dir-mount.ts";

// A runner container as the compose file makes it: the root is overlay, /var/lib/yard is a bind mount from the host.
const mountinfo = [
	"612 520 0:52 / / rw,relatime master:301 - overlay overlay rw,lowerdir=/var/lib/docker/overlay2/l/A",
	"613 612 0:55 / /proc rw,nosuid,nodev,noexec,relatime - proc proc rw",
	"620 612 8:1 /var/lib/yard /var/lib/yard rw,relatime - ext4 /dev/sda1 rw",
	"621 612 8:1 /var/lib/docker/containers/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef/hostname /etc/hostname rw,relatime - ext4 /dev/sda1 rw",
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

// The same container as `docker inspect -f '{{json .Mounts}}'` reports it.
const compose = [
	{ Type: "bind", Source: "/var/run/docker.sock", Destination: "/var/run/docker.sock" },
	{ Type: "bind", Source: "/var/lib/yard", Destination: "/var/lib/yard" },
	{ Type: "bind", Source: "/etc/machine-id", Destination: "/etc/machine-id" },
];

describe("whether the host's Docker sees the data directory at the same path", () => {
	test("RUNNER_DATA_DIR beside the volume names the value, the mounted folder and the fix", () => {
		const problem = dataDirNotSharedOnHost("/var/lib/yard-130p", compose);
		expect(problem).toBe(
			"RUNNER_DATA_DIR is /var/lib/yard-130p, but this container only shares /var/lib/yard with the host, so Docker cannot see this computer's files and no workspace can start. Remove RUNNER_DATA_DIR to use /var/lib/yard, or set it to a folder inside it such as /var/lib/yard/runner-2.",
		);
	});

	test("the data directory itself or a folder inside the volume is fine", () => {
		expect(dataDirNotSharedOnHost("/var/lib/yard", compose)).toBeNull();
		expect(dataDirNotSharedOnHost("/var/lib/yard/runner-2", compose)).toBeNull();
	});

	test("a volume mounted from another host path is reported, with where the host has it", () => {
		const mounts = [...compose.filter((m) => m.Destination !== "/var/lib/yard"), { Type: "bind", Source: "/srv/yard", Destination: "/var/lib/yard-2" }];
		const problem = dataDirNotSharedOnHost("/var/lib/yard-2", mounts);
		expect(problem).toContain("RUNNER_DATA_DIR is /var/lib/yard-2");
		expect(problem).toContain("/srv/yard");
		expect(problem).toContain("/var/lib/yard:/var/lib/yard");
		// A named volume is just as invisible: Docker keeps it under its own folder.
		expect(dataDirNotSharedOnHost("/data", [{ Type: "volume", Source: "/var/lib/docker/volumes/yard/_data", Destination: "/data" }])).toContain("/var/lib/docker/volumes/yard/_data");
	});

	test("the folder named in the fix is the one actually shared, never a socket or a system file", () => {
		const mounts = [compose[0]!, compose[2]!, { Type: "bind", Source: "/opt/yard", Destination: "/opt/yard" }];
		expect(dataDirNotSharedOnHost("/var/lib/yard", mounts)).toContain("only shares /opt/yard with the host");
		expect(dataDirNotSharedOnHost("/var/lib/yard", mounts, (path) => path !== "/opt/yard")).toContain("shares no folder with the host");
	});

	test("the container id comes from the hostname file Docker mounts, else HOSTNAME", () => {
		expect(ownContainerId(mountinfo, "ignored")).toBe("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef");
		expect(ownContainerId("612 520 0:52 / / rw - overlay overlay rw", "0123abcd")).toBe("0123abcd");
		expect(ownContainerId("612 520 0:52 / / rw - overlay overlay rw", "")).toBeNull();
	});

	test("without docker inspect, mountinfo names the shared folder in the same message", () => {
		expect(dataDirNotShared("/var/lib/yard-130p", mountinfo)).toBe(dataDirNotSharedOnHost("/var/lib/yard-130p", compose));
	});
});

describe("a runner that is not in a container", () => {
	test("reports no problem", async () => {
		const { checkDataDirShared } = await import("./data-dir-mount.ts");
		const { existsSync } = await import("node:fs");
		if (existsSync("/.dockerenv")) return;
		expect(await checkDataDirShared("/var/lib/yard-130p", async () => ({ code: 1, stdout: "", stderr: "" }) as never)).toBeNull();
	});
});
