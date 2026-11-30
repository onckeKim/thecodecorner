import Link from "next/link";

import { formatPercent, type AttemptSummary } from "@/lib/assessment/state";
import { formatDate } from "@/lib/utils";

/** Submitted attempts, newest first. In-progress attempts are never shown as results. */
export function AttemptHistory({ attempts, reviewHref }: { attempts: AttemptSummary[]; reviewHref: (attemptId: string) => string }) {
  if (!attempts.length) return null;
  return (
    <div className="grid gap-2">
      <h4 className="m-0 text-sm font-semibold">Attempt history</h4>
      <div className="table-wrap" tabIndex={0}>
        <table className="data">
          <thead>
            <tr>
              <th scope="col">Attempt</th>
              <th scope="col">Date</th>
              <th scope="col">Score</th>
              <th scope="col">Result</th>
              <th scope="col"><span className="sr-only">Review</span></th>
            </tr>
          </thead>
          <tbody>
            {attempts.map((a) => (
              <tr key={a.id}>
                <td>#{a.attemptNumber}</td>
                <td>{formatDate(a.submittedAt)}</td>
                <td>{formatPercent(a.percent)} <span className="text-subtle">({a.pointsEarned}/{a.pointsAvailable} pts)</span></td>
                <td>{a.passed ? <span className="font-medium text-success">✓ Passed</span> : <span>✗ Not passed</span>}</td>
                <td><Link className="link" href={reviewHref(a.id)}>Review<span className="sr-only"> attempt {a.attemptNumber}</span></Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
