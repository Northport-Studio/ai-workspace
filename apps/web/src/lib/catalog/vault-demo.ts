/** A demo org vault for the capture targets: one runner holds it, one waits for an admin. */
export const DEMO_VAULT = {
	vault: { id: "vlt_demo00000000000000000000", publicKey: "XoSIJcEhYQciJOkc_ccVYEKJBg0d5zDkdd-B-e2i4AQ", fingerprint: "k3f9-2mdx-q8vt-0hra-p5nc", createdAt: "2026-10-01T09:00:00.000Z" },
	holders: [{ runnerId: "rnr_demo_holder", name: "northport-01", scope: "org", online: true, ready: true, loaded: true, error: null, fingerprint: "m2c8-t9fe-1qpa-7kdw-c0vz", approvedBy: null, createdAt: "2026-10-01T09:00:00.000Z" }],
	pending: [{ runnerId: "rnr_demo_pending", name: "northport-02", scope: "org", online: true, hostname: "build-box", fingerprint: "7wq1-a0zd-mm4e-t2kc-9fbx" }],
	canManage: true,
	reachable: true,
	sealedSecrets: 12,
};

/** The same vault when no online runner can share its key: the holder never opened it, and an approved runner waits in vain. */
export const DEMO_VAULT_STUCK = {
	...DEMO_VAULT,
	holders: [
		{ ...DEMO_VAULT.holders[0]!, loaded: false, error: "The computer could not open the key (unwrap_failed)." },
		{ runnerId: "rnr_demo_waiting", name: "northport-02", scope: "org", online: true, ready: false, loaded: false, error: "northport-01 could not share the key: vault_missing: This computer has no vault access (vlt_demo00000000000000000000).", fingerprint: "7wq1-a0zd-mm4e-t2kc-9fbx", approvedBy: "usr_demo", createdAt: "2026-10-19T09:00:00.000Z" },
	],
	pending: [],
	reachable: false,
};
