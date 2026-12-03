import { sql } from "drizzle-orm";
import { getDb } from "@/db/index";
import { logCustomerActivity } from "@/lib/customers/activities";
import { normalizeEmail } from "@/lib/customers/normalize";
import { CustomerActivityTypes } from "@/lib/customers/types";
import { isValidEmail } from "@/lib/event-notify-signups";
import { getStripe } from "@/lib/stripe";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type ChangeEmailResult =
  | { ok: true; from: string; to: string; bookings: number }
  | { ok: false; error: string };

/**
 * Moves a customer to a new address, everywhere at once: login, customer,
 * bookings, memberships (and Stripe), waitlists, invites, makers. The mail
 * log keeps the address each mail really went to; it is tied to the customer
 * by id, so nothing they were sent gets lost. Refused when the new address
 * already belongs to someone: two people are not merged here.
 */
export async function changeCustomerEmail(customerId: string, newEmail: string, by = "admin"): Promise<ChangeEmailResult> {
  const to = normalizeEmail(newEmail);
  if (!isValidEmail(to)) return { ok: false, error: "Geen geldig e-mailadres" };
  const db = getDb();

  const [customer] = (await db.execute(sql`select id, email_normalized from customers where id = ${customerId}`)) as unknown as Array<{
    id: string;
    email_normalized: string;
  }>;
  if (!customer) return { ok: false, error: "Klant niet gevonden" };
  const from = customer.email_normalized;
  if (from === to) return { ok: false, error: "Dat is al het adres" };

  const [taken] = (await db.execute(sql`
    select 'klant' as what from customers where email_normalized = ${to}
    union all select 'account' from auth.users where lower(email) = ${to}
    limit 1`)) as unknown as Array<{ what: string }>;
  if (taken) return { ok: false, error: `Er is al een ${taken.what} met ${to}` };

  // The login first: if that fails, nothing has changed yet.
  const [user] = (await db.execute(sql`select id from auth.users where lower(email) = ${from} limit 1`)) as unknown as Array<{ id: string }>;
  const auth = user ? createSupabaseAdminClient().auth.admin : null;
  if (user && auth) {
    const { error } = await auth.updateUserById(user.id, { email: to, email_confirm: true });
    if (error) return { ok: false, error: `Inloggen omzetten lukte niet: ${error.message}` };
  }

  let moved = 0;
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`update customers set email = ${to}, email_normalized = ${to}, updated_at = now() where id = ${customerId}`);
      const bookings = (await tx.execute(sql`
        update bookings set email = ${to}
        where customer_id = ${customerId} or lower(trim(email)) = ${from}
        returning id`)) as unknown as Array<{ id: string }>;
      moved = bookings.length;
      for (const b of bookings) {
        await tx.execute(sql`insert into booking_events (booking_id, type, payload)
          values (${b.id}, 'admin_email_changed', ${JSON.stringify({ from, to, by })}::jsonb)`);
      }
      await tx.execute(sql`update memberships set email = ${to} where customer_id = ${customerId} or lower(trim(email)) = ${from}`);
      await tx.execute(sql`update membership_payments set email = ${to} where lower(trim(email)) = ${from}`);
      await tx.execute(sql`update waitlist_signups set email = ${to} where customer_id = ${customerId} or lower(trim(email)) = ${from}`);
      await tx.execute(sql`update sunday_table_signups set email = ${to} where customer_id = ${customerId} or lower(trim(email)) = ${from}`);
      for (const table of ["event_notify_signups", "jouw_tafel_guests", "makers", "ambassador_applications", "sunday_table_waitlist_invites"]) {
        await tx.execute(sql`update ${sql.identifier(table)} set email = ${to} where lower(trim(email)) = ${from}`);
      }
      for (const table of ["invite_subscribers", "invite_sends", "invite_declines", "invite_pref_changes", "maker_referrals", "maker_commissions"]) {
        await tx.execute(sql`update ${sql.identifier(table)} set email_normalized = ${to} where email_normalized = ${from}`);
      }
      if (user) await tx.execute(sql`update account_welcome_emails set email = ${to} where user_id = ${user.id}`);
    });
  } catch (error) {
    // Put the login back, so the two stay the same.
    if (user && auth) await auth.updateUserById(user.id, { email: from, email_confirm: true }).catch(() => undefined);
    return { ok: false, error: `Omzetten lukte niet: ${error instanceof Error ? error.message : String(error)}` };
  }

  // Receipts and invoices for a membership go to the new address too.
  const stripeIds = (await db.execute(sql`
    select distinct stripe_customer_id from memberships
    where customer_id = ${customerId} and stripe_customer_id is not null`)) as unknown as Array<{ stripe_customer_id: string }>;
  for (const s of stripeIds) {
    await getStripe()
      .customers.update(s.stripe_customer_id, { email: to })
      .catch((error: unknown) => console.error("[change-email] stripe customer not updated:", error));
  }

  await logCustomerActivity({
    customerId,
    type: CustomerActivityTypes.emailChanged,
    title: "E-mailadres gewijzigd",
    description: `${from} → ${to}`,
    metadata: { from, to, by, bookings: moved },
  }).catch(() => undefined);

  return { ok: true, from, to, bookings: moved };
}
