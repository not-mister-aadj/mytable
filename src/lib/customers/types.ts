export const CustomerActivityTypes = {
  bookingCreated: "booking_created",
  checkoutStarted: "checkout_started",
  paymentCompleted: "payment_completed",
  paymentFailed: "payment_failed",
  bookingMoved: "booking_moved",
  bookingCancelled: "booking_cancelled",
  waitlistJoined: "waitlist_joined",
  emailSent: "email_sent",
  noteAdded: "note_added",
  accountFrozen: "account_frozen",
  accountUnfrozen: "account_unfrozen",
  sundayMissed: "sunday_missed",
  bookingUnblocked: "booking_unblocked",
  paymentRefunded: "payment_refunded",
  paymentDisputed: "payment_disputed",
  emailChanged: "email_changed",
} as const;

export type CustomerActivityType =
  (typeof CustomerActivityTypes)[keyof typeof CustomerActivityTypes];

export type CustomerStatusKey =
  | "new"
  | "paying"
  | "repeat"
  | "waitlist_only"
  | "payment_issue";

export type UpsertCustomerInput = {
  email: string;
  customerName?: string | null;
  language?: string | null;
  /**
   * When true, overwrite customers.language.
   * Default keeps an existing preference (account language wins over checkout UI).
   */
  setLanguage?: boolean;
  preferredCity?: string | null;
  phone?: string | null;
};
