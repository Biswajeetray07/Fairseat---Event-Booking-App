import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { RETRY_SAFELY } from "../../lib/retry";
import { signIn } from "../auth/auth.api";
import type { CurrentUser } from "../auth/auth.types";
import { endSession, sessionQuery, startSession } from "../auth/session";
import {
  becomeOrganizer,
  changePassword,
  fetchDevices,
  signOutDevice,
  signOutOtherDevices,
  updateName,
} from "./account.api";
import type { ChangePasswordInput } from "./account.types";

const DEVICES_KEY = ["devices"];

/** Every part of the app sees the change, such as the links in the menu. */
function saveUser(queryClient: QueryClient, user: CurrentUser): void {
  // Someone who signed out while they waited for the answer stays signed out
  queryClient.setQueryData(sessionQuery.queryKey, (current) => current && user);
}

export function useUpdateName() {
  const queryClient = useQueryClient();
  return useMutation({
    ...RETRY_SAFELY,
    mutationFn: updateName,
    onSuccess: (user) => saveUser(queryClient, user),
  });
}

export function useBecomeOrganizer() {
  const queryClient = useQueryClient();
  return useMutation({
    ...RETRY_SAFELY,
    mutationFn: becomeOrganizer,
    onSuccess: (user) => saveUser(queryClient, user),
  });
}

/**
 * The server signs out every device, so this one signs in again with the new password. If that
 * does not work, the password is still changed, and the visitor is asked to sign in.
 */
export function useChangePassword(email: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: ChangePasswordInput) => {
      await changePassword(input);
      try {
        const { accessToken } = await signIn({ email, password: input.newPassword });
        await startSession(queryClient, accessToken);
      } catch {
        endSession(queryClient);
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: DEVICES_KEY }),
  });
}

export function useDevices() {
  return useQuery({
    queryKey: DEVICES_KEY,
    queryFn: ({ signal }) => fetchDevices(signal),
    staleTime: 0,
  });
}

/** Takes the ID of a device, or "others" for all of them except this one. */
export function useSignOutDevice() {
  const queryClient = useQueryClient();
  return useMutation({
    ...RETRY_SAFELY,
    mutationFn: (device: string) =>
      device === "others" ? signOutOtherDevices() : signOutDevice(device),
    onSuccess: async (devices) => {
      // An older answer that is still on its way would bring the device back
      await queryClient.cancelQueries({ queryKey: DEVICES_KEY });
      queryClient.setQueryData(DEVICES_KEY, devices);
    },
  });
}
