import { useMutation } from "@tanstack/react-query";
import { useCloudAccount } from "./cloud-session.ts";

export const SIGN_OUT_FAILED =
  "Couldn’t sign out, so you’re still signed in. Check your connection and try again.";

export function useCloudSignOut() {
  const account = useCloudAccount();
  return useMutation({
    mutationFn: () => account?.session.signOut() ?? Promise.resolve(),
  });
}
