// Adds the signed-in user to Express's Request type. The authenticate middleware sets it.

declare namespace Express {
  interface Request {
    user?: {
      id: string;
      email: string;
      name: string | null;
      role: "BUYER" | "ORGANIZER";
      createdAt: Date;
    };
  }
}
