"use client";

import { useState, type ReactNode } from "react";

/** A server-action form whose save button only shows once something in it changed. */
export function DirtyForm({
  action,
  className,
  children,
  label = "Opslaan",
}: {
  action: (formData: FormData) => void | Promise<void>;
  className?: string;
  children: ReactNode;
  label?: string;
}) {
  const [dirty, setDirty] = useState(false);
  return (
    <form
      action={async (fd) => {
        await action(fd);
        setDirty(false);
      }}
      onChange={() => setDirty(true)}
      onReset={() => setDirty(false)}
      className={className}
    >
      {children}
      {dirty ? (
        <>
          <button type="submit" className="rounded-full bg-burgundy px-3.5 py-1.5 text-xs font-semibold text-cream transition hover:bg-wine">
            {label}
          </button>
          <button type="reset" className="text-xs text-wine/50 hover:text-wine">
            Terug
          </button>
        </>
      ) : null}
    </form>
  );
}
