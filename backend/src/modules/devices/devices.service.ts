import { ConflictError } from "../../errors/app.error.js";
import { hashToken } from "../../lib/jwt.js";
import { toDeviceDTO, type DeviceDTO } from "./devices.dto.js";
import { devicesRepository } from "./devices.repository.js";

export class DevicesService {
  /** The refresh token tells which device is asking. */
  async list(userId: string, refreshToken: string | undefined): Promise<DeviceDTO[]> {
    const [sessions, currentDeviceId] = await Promise.all([
      devicesRepository.findSignedIn(userId),
      this.findCurrentDevice(userId, refreshToken),
    ]);
    return sessions.map((session) => toDeviceDTO(session, currentDeviceId));
  }

  /** Doing it again, or with an ID that is not theirs, changes nothing. */
  async signOut(
    userId: string,
    deviceId: string,
    refreshToken: string | undefined,
  ): Promise<DeviceDTO[]> {
    await devicesRepository.signOut(userId, deviceId);
    return this.list(userId, refreshToken);
  }

  async signOutOthers(userId: string, refreshToken: string | undefined): Promise<DeviceDTO[]> {
    const currentDeviceId = await this.findCurrentDevice(userId, refreshToken);
    // Without knowing which one to keep, this would sign out everything
    if (!currentDeviceId) {
      throw new ConflictError(
        "We could not tell which device you are using. Sign out here, sign in again, and then try once more.",
        { code: "DEVICE_UNKNOWN" },
      );
    }

    await devicesRepository.signOut(userId, { not: currentDeviceId });
    return this.list(userId, refreshToken);
  }

  private async findCurrentDevice(userId: string, refreshToken: string | undefined) {
    return refreshToken ? devicesRepository.findDeviceId(userId, hashToken(refreshToken)) : null;
  }
}

export const devicesService = new DevicesService();
