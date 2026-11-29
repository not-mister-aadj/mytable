/** A guest's profile photo, or their initials when they have none. */
export function GuestAvatar({ name, photoUrl, size = 32 }: { name: string; photoUrl: string | null; size?: number }) {
  const style = { width: size, height: size };
  if (photoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={photoUrl} alt="" style={style} className="shrink-0 rounded-full object-cover ring-1 ring-wine/10" />;
  }
  const initials =
    name
      .trim()
      .split(/\s+/)
      .filter((w) => /^\p{L}/u.test(w))
      .map((w) => w[0]!.toUpperCase())
      .filter((_, i, all) => i === 0 || i === all.length - 1)
      .join("") || "?";
  return (
    <span
      aria-hidden
      style={{ ...style, fontSize: Math.round(size * 0.38) }}
      className="flex shrink-0 items-center justify-center rounded-full bg-burgundy/[0.08] font-semibold text-burgundy"
    >
      {initials}
    </span>
  );
}
