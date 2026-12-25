import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";

/** Leaves out the password hash, so it cannot end up in a response by accident. */
const PUBLIC_FIELDS = {
  id: true,
  email: true,
  name: true,
  role: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

export class UserRepository {
  async findById(id: string) {
    return prisma.user.findUnique({
      where: { id },
      select: { ...PUBLIC_FIELDS, tokenVersion: true },
    });
  }

  async updateName(id: string, name: string | null) {
    return prisma.user.update({ where: { id }, data: { name }, select: PUBLIC_FIELDS });
  }

  async makeOrganizer(id: string) {
    return prisma.user.update({
      where: { id },
      data: { role: "ORGANIZER" },
      select: PUBLIC_FIELDS,
    });
  }
}

export const userRepository = new UserRepository();
