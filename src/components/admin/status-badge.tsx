/** Status pill; the word is always shown, so status never relies on colour alone. */
export function StatusBadge({ status }: { status: string }) {
  const ok = ["published", "active", "passed", "processed", "ready"].includes(status);
  const bad = ["archived", "revoked", "failed", "not_passed", "issue", "withdrawn"].includes(status);
  return <span className={`level ${ok ? "level--easy" : bad ? "level--hard" : "level--medium"}`}>{status.replace(/_/g, " ")}</span>;
}
