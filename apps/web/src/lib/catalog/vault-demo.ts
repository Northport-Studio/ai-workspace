/** A demo org vault for the capture targets: one runner holds it, one waits for an admin. */
export const DEMO_VAULT = {
	vault: { id: "vlt_demo00000000000000000000", publicKey: "XoSIJcEhYQciJOkc_ccVYEKJBg0d5zDkdd-B-e2i4AQ", fingerprint: "k3f9-2mdx-q8vt-0hra-p5nc", createdAt: "2026-10-01T09:00:00.000Z" },
	holders: [{ runnerId: "rnr_demo_holder", name: "northport-01", scope: "org", online: true, ready: true, fingerprint: "m2c8-t9fe-1qpa-7kdw-c0vz", approvedBy: null, createdAt: "2026-10-01T09:00:00.000Z" }],
	pending: [{ runnerId: "rnr_demo_pending", name: "northport-02", scope: "org", online: true, hostname: "build-box", fingerprint: "7wq1-a0zd-mm4e-t2kc-9fbx" }],
	canManage: true,
};
