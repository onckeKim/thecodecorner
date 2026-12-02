"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const GROUPS: { label: string; adminOnly: boolean; items: { href: string; label: string }[] }[] = [
  { label: "Operations", adminOnly: true, items: [{ href: "/admin", label: "Dashboard" }, { href: "/admin/health", label: "Curriculum health" }, { href: "/admin/reports", label: "Reports" }] },
  { label: "Reviews", adminOnly: false, items: [{ href: "/admin/reviews", label: "Submissions" }] },
  {
    label: "Curriculum", adminOnly: true,
    items: [{ href: "/admin/paths", label: "Learning paths" }, { href: "/admin/courses", label: "Courses" }, { href: "/admin/modules", label: "Modules" }, { href: "/admin/lessons", label: "Lessons" }, { href: "/admin/resources", label: "Resources" }],
  },
  {
    label: "Activities", adminOnly: true,
    items: [{ href: "/admin/assessments", label: "Assessments" }, { href: "/admin/sql-challenges", label: "SQL challenges" }, { href: "/admin/datasets", label: "Datasets" }, { href: "/admin/projects", label: "Projects" }],
  },
  { label: "People", adminOnly: true, items: [{ href: "/admin/learners", label: "Learners" }, { href: "/admin/certificates", label: "Certificates" }] },
  { label: "Rewards", adminOnly: true, items: [{ href: "/admin/xp", label: "XP & levels" }, { href: "/admin/achievements", label: "Achievements" }] },
  { label: "Platform", adminOnly: true, items: [{ href: "/admin/audit", label: "Audit log" }, { href: "/admin/settings", label: "Settings" }] },
];

export function AdminNav({ isAdmin }: { isAdmin: boolean }) {
  const pathname = usePathname();
  const current = (href: string) => pathname === href || (href !== "/admin" && pathname.startsWith(`${href}/`));
  return (
    <nav aria-label="Admin">
      <div className="flex gap-4 overflow-x-auto pb-2 lg:grid lg:gap-4 lg:overflow-visible">
        {GROUPS.filter((g) => isAdmin || !g.adminOnly).map((g) => (
          <div key={g.label} className="min-w-max lg:min-w-0">
            <p className="mb-1 font-code text-[0.7rem] uppercase tracking-wider text-subtle">{g.label}</p>
            <ul className="m-0 flex list-none gap-1 p-0 lg:grid">
              {g.items.map((item) => (
                <li key={item.href}>
                  <Link className="nav-link block whitespace-nowrap" href={item.href} aria-current={current(item.href) ? "page" : undefined}>{item.label}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
