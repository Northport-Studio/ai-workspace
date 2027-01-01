/**
 * Things a runner does on the machine it runs on, for the person at it (wave 18): `machine.wake` sends a Wake-on-LAN
 * packet for another machine on its network, and `files.reveal` shows a project's file in the OS file manager (desktop
 * runners only: Finder, Explorer, the Linux desktop's file manager). Both since 0.74.0, behind their features.
 */
import { z } from "zod";
import { defineMethod, Ipv4, MacAddress } from "./link.ts";

const WorkspaceId = z.string().min(1).max(64);

/** In `RunnerCapabilities.features` when a runner sends Wake-on-LAN packets (`machine.wake`). */
export const MACHINE_WAKE_FEATURE = "machine-wake@1";
/** In `RunnerCapabilities.features` when a desktop runner shows files in the OS file manager (`files.reveal`). */
export const FILES_REVEAL_FEATURE = "files-reveal@1";

export const machineLocalMethods = {
	/** Sends the Wake-on-LAN magic packet for `mac` to `broadcast` (UDP 9 and 7). Answers how many packets went out. */
	"machine.wake": defineMethod(z.object({ mac: MacAddress, broadcast: Ipv4 }), z.object({ sent: z.number().int() })),
	/** Shows a file (or folder) of a project in the OS file manager on this machine. Refused on a runner not set up by the desktop app. */
	"files.reveal": defineMethod(z.object({ workspaceId: WorkspaceId, path: z.string().max(1000) }), z.object({ shown: z.literal(true) })),
} as const;
