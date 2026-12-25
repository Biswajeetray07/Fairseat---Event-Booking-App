import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";

const MAX_DEVICES = 50;

const DEVICE_FIELDS = {
  deviceId: true,
  userAgent: true,
  ipAddress: true,
  createdAt: true,
} satisfies Prisma.SessionSelect;

export type DeviceSession = Prisma.SessionGetPayload<{ select: typeof DEVICE_FIELDS }>;

export class DevicesRepository {
  /** Renewing a sign in replaces its session, so each device has one that is not revoked. */
  async findSignedIn(userId: string): Promise<DeviceSession[]> {
    return prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: DEVICE_FIELDS,
      orderBy: { createdAt: "desc" },
      take: MAX_DEVICES,
    });
  }

  /** Also finds a session that another tab has just renewed. It is still the same device. */
  async findDeviceId(userId: string, tokenHash: string): Promise<string | null> {
    const session = await prisma.session.findFirst({
      where: { userId, tokenHash },
      select: { deviceId: true },
    });
    return session?.deviceId ?? null;
  }

  /** Ends the sign in on one device, or on every device except one. */
  async signOut(userId: string, device: string | { not: string }): Promise<void> {
    await prisma.$transaction(async (tx) => {
      // Waits for a device that is renewing its sign in right now, so that the renewed one is
      // deleted too. See rotateSession in auth.repository.ts.
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;

      const { count } = await tx.session.deleteMany({ where: { userId, deviceId: device } });
      if (count === 0) return;

      // Stops every access token at once, so a stolen one does not work for another 15 minutes.
      // Devices that are still signed in fetch a new one without anybody noticing.
      await tx.user.update({
        where: { id: userId },
        data: { tokenVersion: { increment: 1 } },
      });
    });
  }
}

export const devicesRepository = new DevicesRepository();
