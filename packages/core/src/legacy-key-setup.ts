import type {
  LoginAttemptState as CurrentLoginAttemptState,
  LoginAttemptView as CurrentLoginAttemptView,
} from "./local-auth-api.ts";

/**
 * Docs are no longer encrypted before they sync, so there is no key to set up,
 * recover or pass between machines, and no runtime serves any of this. The
 * board still has screens written against these names. This file keeps them
 * compiling, is exported to the browser only, and goes away with them.
 */

/** @deprecated No login asks for a key. */
export const REPLACEMENT_KEY_WARNING =
  "A fresh key cannot decrypt your existing synced documents.";
/** @deprecated No login asks for a key. */
export const REPLACEMENT_KEY_CONFIRMATION = "GENERATE NEW KEY";

/** @deprecated */
export type KeyTransferRequestState =
  | "waiting-for-approval"
  | "comparing"
  | "complete"
  | "denied"
  | "cancelled"
  | "expired"
  | "failed";

/** @deprecated */
export interface PendingKeyTransfer {
  requestId: string;
  locator: string;
  machineName: string;
  expiresAt: string;
}

/** @deprecated */
export interface KeyTransferInspection {
  requestId: string;
  locator: string;
  machineName: string;
  verificationCode?: string;
  state: "waiting-for-reveal" | "comparing" | "gone";
}

/** @deprecated */
export interface KeyTransferRequestView {
  requestId: string;
  locator: string;
  machineName: string;
  state: KeyTransferRequestState;
  verificationCode?: string;
  error?: string;
}

/** The login states a runtime reports, plus two that none does any more. */
export type LoginAttemptState =
  | CurrentLoginAttemptState
  | "waiting-for-existing-key"
  | "showing-generated-key";

export interface LoginAttemptView
  extends Omit<CurrentLoginAttemptView, "state"> {
  state: LoginAttemptState;
  /** @deprecated */
  generatedKey?: string;
  /** @deprecated */
  transfer?: KeyTransferRequestView;
}
