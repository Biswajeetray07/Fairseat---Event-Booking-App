import bcrypt from "bcryptjs";
import { BadRequestError } from "../errors/app.error.js";

const COST = 10;
const MAX_PASSWORD_BYTES = 72;

/** Not the hash of any real password. It has the same cost as real ones. */
const DUMMY_HASH = "$2b$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234";

/**
 * bcrypt ignores everything after 72 bytes. Request validation already rejects longer
 * passwords, so this only fires if a new code path forgets to.
 */
export class PasswordHashInputError extends BadRequestError {
  constructor() {
    super(`Password cannot exceed ${MAX_PASSWORD_BYTES} bytes`);
  }
}

export async function hashPassword(password: string): Promise<string> {
  if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
    throw new PasswordHashInputError();
  }
  return bcrypt.hash(password, COST);
}

export async function comparePassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

/**
 * Takes as long as a real check, so the response time does not reveal whether an account
 * exists.
 */
export async function comparePasswordForMissingUser(password: string): Promise<void> {
  await bcrypt.compare(password, DUMMY_HASH);
}
