/** A browser that is signed in to the account. */
export interface Device {
  id: string;
  /** For example "Chrome on Windows". */
  name: string;
  type: "MOBILE" | "COMPUTER";
  ipAddress: string | null;
  lastActiveAt: string;
  /** The one that is showing this page. */
  isCurrent: boolean;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}
