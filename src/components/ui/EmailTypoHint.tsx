"use client";

import { useEffect, useState } from "react";
import { suggestEmailFix } from "@/lib/email-typo";

/**
 * "Bedoel je naomi@gmail.com?" under an email field, once the guest stops
 * typing for a moment. A tap fills in the suggested address.
 */
export function EmailTypoHint({
  email,
  onFix,
  locale = "nl",
  className = "",
}: {
  email: string;
  onFix: (email: string) => void;
  locale?: string;
  className?: string;
}) {
  const [settled, setSettled] = useState(email);
  useEffect(() => {
    const id = setTimeout(() => setSettled(email), 700);
    return () => clearTimeout(id);
  }, [email]);

  const fix = settled === email ? suggestEmailFix(email) : null;
  if (!fix) return null;
  const at = fix.lastIndexOf("@");
  return (
    <p className={`text-sm text-wine/80 ${className}`} role="status">
      {locale === "en" ? "Did you mean " : "Bedoel je "}
      <button type="button" onClick={() => onFix(fix)} className="font-semibold text-burgundy underline underline-offset-2 hover:text-wine">
        {fix.slice(0, at)}
        <strong>{fix.slice(at)}</strong>
      </button>
      ?
    </p>
  );
}
