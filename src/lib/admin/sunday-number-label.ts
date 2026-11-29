/** Client-safe. */
/** "1e zondag · nieuw", "3e zondag"; null without a number. */
export function sundayNumberLabel(n: number | null | undefined): string | null {
  if (!n || n < 1) return null;
  return n === 1 ? "1e zondag · nieuw" : `${n}e zondag`;
}
