import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  confirmEmail,
  requestPasswordReset,
  resendCode,
  resetPassword,
  signIn,
  signOut,
  signUp,
} from "./auth.api";
import type { CurrentUser, SignInInput } from "./auth.types";
import { clearPendingSignUp } from "./pending-sign-up";
import { endSession, sessionQuery, startSession } from "./session";

interface Session {
  /** Null if nobody is signed in, and also while that is still being checked. */
  user: CurrentUser | null;
  isLoading: boolean;
}

export function useSession(): Session {
  const { data, isPending } = useQuery(sessionQuery);
  return { user: data ?? null, isLoading: isPending };
}

/** Stays pending until the user's details are loaded, so the page can move on right after. */
export function useSignIn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: SignInInput) => {
      const { accessToken } = await signIn(input);
      await startSession(queryClient, accessToken);
    },
  });
}

export function useSignUp() {
  return useMutation({ mutationFn: signUp });
}

/** Confirming the emailed code creates the account and signs in. */
export function useConfirmEmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      registrationToken,
      code,
    }: {
      registrationToken: string;
      code: string;
    }) => {
      const { accessToken } = await confirmEmail(registrationToken, code);
      clearPendingSignUp();
      await startSession(queryClient, accessToken);
    },
  });
}

export function useResendCode() {
  return useMutation({ mutationFn: resendCode });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: signOut,
    onSuccess: () => endSession(queryClient),
  });
}

export function useRequestPasswordReset() {
  return useMutation({ mutationFn: requestPasswordReset });
}

export function useResetPassword() {
  return useMutation({ mutationFn: resetPassword });
}
