import { toCurrentUserDTO, type CurrentUserDTO } from "./user.dto.js";
import { userRepository } from "./user.repository.js";
import type { UpdateProfileInput } from "./user.validator.js";

export class UserService {
  async updateProfile(userId: string, input: UpdateProfileInput): Promise<CurrentUserDTO> {
    return toCurrentUserDTO(await userRepository.updateName(userId, input.name));
  }

  /**
   * Organizers can do everything buyers can, so nothing is lost. There is no way back, because
   * the events of an organizer need someone who can run them. Doing it twice changes nothing.
   */
  async becomeOrganizer(userId: string): Promise<CurrentUserDTO> {
    return toCurrentUserDTO(await userRepository.makeOrganizer(userId));
  }
}

export const userService = new UserService();
