/** External link: opens in a new tab, never passes the opener or referrer, and says so to screen readers. */
export function ExternalLink({ href, children, className = "link" }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <a className={className} href={href} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer">
      {children}
      <span aria-hidden="true"> ↗</span>
      <span className="sr-only"> (opens in a new tab, outside The Code Corner)</span>
    </a>
  );
}
