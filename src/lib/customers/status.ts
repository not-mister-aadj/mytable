import type { CustomerStatusKey } from "@/lib/customers/types";

export function resolveCustomerStatus(input: {
  paidBookingsCount: number;
  totalBookings: number;
  failedPaymentsCount: number;
  waitlistCount: number;
}): CustomerStatusKey {
  if (input.paidBookingsCount > 1) return "repeat";
  if (input.paidBookingsCount === 1) return "paying";
  if (input.failedPaymentsCount > 0) return "payment_issue";
  if (input.totalBookings > 0) return "new";
  if (input.waitlistCount > 0) return "waitlist_only";
  return "new";
}

export function customerStatusLabel(status: CustomerStatusKey): string {
  switch (status) {
    case "repeat":
      return "terug";
    case "paying":
      return "1 keer";
    case "payment_issue":
      return "betaling mislukt";
    case "waitlist_only":
      return "wachtlijst";
    default:
      return "nieuw";
  }
}

export function customerStatusPillClass(status: CustomerStatusKey): string {
  switch (status) {
    case "repeat":
      return "bg-emerald-50 text-emerald-800 ring-emerald-200/60";
    case "paying":
      return "bg-amber-50 text-amber-800 ring-amber-200/60";
    case "payment_issue":
      return "bg-red-50 text-red-800 ring-red-200/60";
    case "waitlist_only":
      return "bg-wine/5 text-wine/70 ring-wine/10";
    default:
      return "bg-cream text-wine/70 ring-border-subtle";
  }
}

/** The admin label: "1e keer", "2e keer", ... for who paid, else the status. */
export function customerTimesLabel(status: CustomerStatusKey, paidBookingsCount: number): string {
  return paidBookingsCount > 0 ? `${paidBookingsCount}e keer` : customerStatusLabel(status);
}
