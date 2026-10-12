import { z } from "zod";
import { MAX_ENVELOPE_LENGTH } from "../vault/index.ts";

/** A secret sealed to the org vault (`yv1.<vaultId>.<ephemeralPub>.<nonce>.<ciphertext>`); only a runner opens it. */
export const SealedEnvelope = z
	.string()
	.max(MAX_ENVELOPE_LENGTH)
	.regex(/^yv1\.[a-z]{2,5}_[0-9a-z]{10,40}\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$/, "a sealed envelope (yv1.…)")
	.meta({ id: "SealedEnvelope", description: "A secret sealed to the org vault public key. The API stores and forwards it but cannot open it." });
export type SealedEnvelope = z.infer<typeof SealedEnvelope>;
