/** What a signed-in user sees about their own account. */
export interface CurrentUserDTO {
  id: string;
  email: string;
  name: string | null;
  role: "BUYER" | "ORGANIZER";
  createdAt: Date;
}

export function toCurrentUserDTO(user: CurrentUserDTO): CurrentUserDTO {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt,
  };
}
