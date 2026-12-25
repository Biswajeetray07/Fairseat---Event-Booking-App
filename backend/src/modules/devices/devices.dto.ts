import { deviceName, isMobile } from "./device-name.js";
import type { DeviceSession } from "./devices.repository.js";

/** A browser that is signed in to the account. */
export interface DeviceDTO {
  id: string;
  name: string;
  type: "MOBILE" | "COMPUTER";
  ipAddress: string | null;
  /** When it last renewed its sign in, which happens about every 15 minutes while it is used. */
  lastActiveAt: Date;
  /** The one that is asking. */
  isCurrent: boolean;
}

export function toDeviceDTO(session: DeviceSession, currentDeviceId: string | null): DeviceDTO {
  return {
    id: session.deviceId,
    name: deviceName(session.userAgent),
    type: isMobile(session.userAgent) ? "MOBILE" : "COMPUTER",
    // Node writes IPv4 addresses like this when it listens for both kinds
    ipAddress: session.ipAddress?.replace(/^::ffff:/, "") ?? null,
    lastActiveAt: session.createdAt,
    isCurrent: session.deviceId === currentDeviceId,
  };
}
