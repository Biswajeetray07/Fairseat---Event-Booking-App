import { prisma } from "../../lib/prisma.js";

export class UserRepository {
  /** Leaves out the password hash, so it cannot end up in a response by accident. */
  async findById(id: string) {
    return prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        tokenVersion: true,
        createdAt: true,
      },
    });
  }
}

export const userRepository = new UserRepository();
