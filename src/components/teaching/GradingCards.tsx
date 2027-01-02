import type { Grading } from "@/lib/academics/staff-overview";

// How marks are made up and graded (task 0139), read only: the parts and the grade bands that apply to the classes named, as mark entry will use them.
const fmt = (n: number) => String(Math.round(n * 100) / 100);

export function GradingCards({ items, showBranch, part }: { items: Grading[]; showBranch: boolean; part?: "scheme" | "scale" }) {
  // A subject's own scheme uses its class's grades, so it adds nothing to a list of grades.
  const shown = part === "scale" ? items.filter((g) => !g.subject) : items;
  return (
    <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {shown.map((g) => (
        <li key={g.key} className="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <h3 className="text-base font-semibold wrap-break-word text-fg">
            {g.isDefault ? "Branch default" : g.subject ? `${g.subject}: ${g.classes.join(", ")}` : g.classes.join(", ")}
          </h3>
          {g.subject && (
            <p className="text-sm text-fg-muted">
              Subject scheme{g.pending ? ", waiting for approval" : ""} · for mark sheets with no marks yet
            </p>
          )}
          {g.isDefault && g.classes.length > 0 && <p className="text-sm text-fg-muted">Used by {g.classes.join(", ")}</p>}
          {showBranch && <p className="text-sm text-fg-muted">{g.branchName}</p>}
          {g.problem ? (
            <p className="mt-3 text-sm text-fg-muted">{g.problem}</p>
          ) : (
            <>
              {part === "scale" ? null : g.scheme ? (
                <>
                  <p className="mt-3 text-sm text-fg-muted">
                    {g.scheme.name} · out of {fmt(g.scheme.total)}
                  </p>
                  <ul className="mt-2 flex flex-wrap gap-2" aria-label="Parts of the mark">
                    {[...g.scheme.parts, { name: "Exam", max: g.scheme.exam }].map((part) => (
                      <li key={part.name} className="rounded-full bg-surface-2 px-3 py-1 text-sm text-fg">
                        {part.name} <span className="font-semibold">{fmt(part.max)}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="mt-3 text-sm text-fg-muted">No assessment scheme is set up yet.</p>
              )}
              {part === "scheme" ? null : g.bands && g.bands.length > 0 ? (
                <table className="mt-4 w-full text-left text-sm">
                  <caption className="sr-only">Grades</caption>
                  <thead>
                    <tr className="text-xs text-fg-muted">
                      <th scope="col" className="py-1 pr-3 font-semibold">
                        Grade
                      </th>
                      <th scope="col" className="py-1 pr-3 font-semibold">
                        Percent
                      </th>
                      <th scope="col" className="py-1 font-semibold">
                        Remark
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {[...g.bands].reverse().map((b) => (
                      <tr key={b.letter + b.min}>
                        <th scope="row" className="py-1 pr-3 font-semibold text-fg">
                          {b.letter}
                        </th>
                        <td className="py-1 pr-3 text-fg">
                          {fmt(b.min)} to {fmt(b.max)}
                        </td>
                        <td className="py-1 text-fg-muted">{b.remark}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="mt-3 text-sm text-fg-muted">No grade scale is set up yet.</p>
              )}
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
