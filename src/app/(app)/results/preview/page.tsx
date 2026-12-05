import type { Metadata } from "next";
import { requirePageSession } from "@/lib/auth/page-session";
import { PageHeader } from "@/components/shell/PageHeader";
import { TemplatePreviewView } from "@/components/results/TemplatePreviewView";

export const metadata: Metadata = { title: "Template preview" };
export const dynamic = "force-dynamic";

// Report card templates with empty scores (task 0160): `?branch=[&template=]` for a branch's templates, `?school=1[&template=]` for the school templates. Display only: the preview APIs
// decide who may see them, on every request.
export default async function TemplatePreviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePageSession();
  const query = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return (
    <div>
      <div className="print:hidden">
        <PageHeader title="Template preview" description="How each report card looks before any marks are on it." />
      </div>
      <TemplatePreviewView target={{ school: one(query.school) === "1", branchId: one(query.branch), templateId: one(query.template) }} />
    </div>
  );
}
