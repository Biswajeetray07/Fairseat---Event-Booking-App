import { api } from "../../lib/api";
import type { CurrentUser } from "../auth/auth.types";
import type { ChangePasswordInput, Device } from "./account.types";

/** Null removes the name. */
export function updateName(name: string | null): Promise<CurrentUser> {
  return api("/api/users/me", { method: "PATCH", body: { name }, auth: true });
}

export function becomeOrganizer(): Promise<CurrentUser> {
  return api("/api/users/me/organizer", { method: "POST", auth: true });
}

/** Also signs the account out on every device, including this one. */
export function changePassword(input: ChangePasswordInput): Promise<unknown> {
  return api("/api/auth/change-password", { method: "PATCH", body: input, auth: true });
}

export function fetchDevices(signal: AbortSignal): Promise<Device[]> {
  return api("/api/auth/devices", { auth: true, signal });
}

/** Both of these answer with the devices that are left. */
export function signOutDevice(id: string): Promise<Device[]> {
  return api(`/api/auth/devices/${encodeURIComponent(id)}`, { method: "DELETE", auth: true });
}

export function signOutOtherDevices(): Promise<Device[]> {
  return api("/api/auth/devices", { method: "DELETE", auth: true });
}
