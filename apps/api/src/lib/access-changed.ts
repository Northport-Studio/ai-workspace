import type { Broker } from "../ws/broker.ts";

/**
 * Where access changes are announced: an internal channel no browser can subscribe to (the hub knows no `access:`
 * prefix), relayed to every API process like any event, so sockets held by any of them are checked again.
 */
export const ACCESS_CHANNEL = "access";

/**
 * Someone's access may have shrunk. `userId` absent: everyone on that workspace (or org). `sessions`: the person's
 * sessions were ended, so sockets opened with one that is gone close.
 */
export interface AccessChange {
	userId?: string;
	workspaceId?: string;
	orgId?: string;
	sessions?: boolean;
}

export function accessChanged(broker: Broker, change: AccessChange): void {
	broker.publish(ACCESS_CHANNEL, "access.changed", change);
}
