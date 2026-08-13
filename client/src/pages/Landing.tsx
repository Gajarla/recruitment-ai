import { FileSearch, GitBranch, ShieldCheck, Sparkles } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { BrandBackground } from "@/components/BrandBackground";

const FEATURES = [
  {
    icon: FileSearch,
    title: "Automated Document Extraction",
    body: "Job descriptions and resumes are parsed automatically on upload. Position and candidate fields are populated for review, removing the need for manual data entry.",
  },
  {
    icon: Sparkles,
    title: "Multi-Factor AI Evaluation",
    body: "Each Position and Submission pairing is assessed on region, rate, work authorization, and experience, in addition to resume content, to produce a comprehensive fit score.",
  },
  {
    icon: GitBranch,
    title: "End-to-End Pipeline Visibility",
    body: "Positions and Submissions are classified automatically as Shortlisted, Rejected, or Summary. A consolidated Workflow Pipeline view reports the status of each stage.",
  },
  {
    icon: ShieldCheck,
    title: "Role-Based Regional Access",
    body: "HR administrators retain full visibility across all regions. Recruiters for the EU, USA, and India regions are restricted to their respective submissions, enforced at the server level.",
  },
];

export default function Landing() {
  return (
    <div className="min-h-screen relative overflow-hidden bg-[#0b0f14] text-white">
      <BrandBackground variant="hero" />

      <div className="relative flex flex-col min-h-screen">
        <header className="flex items-center justify-between px-6 sm:px-10 py-6">
          <img src="/sailotech-logo.svg" alt="Sailotech" className="h-9 w-auto" />
          <Button variant="gold" asChild>
            <Link href="/login">Sign In</Link>
          </Button>
        </header>

        <main className="flex-1 flex flex-col items-center justify-center text-center px-6 py-16 sm:py-20">
          <p className="text-eyebrow text-white/50 mb-4">Recruitment Submission Portal</p>
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight max-w-3xl">
            AI-Assisted Recruitment Matching and Submission Management
          </h1>
          <p className="text-white/60 text-base sm:text-lg mt-5 max-w-xl">
            This portal extracts structured data from job descriptions and candidate resumes, evaluates each
            pairing against region, rate, work authorization, and experience, and organizes the outcomes into
            a single, auditable pipeline.
          </p>
          <Button variant="gold" size="lg" className="mt-8" asChild>
            <Link href="/login">Access the Portal</Link>
          </Button>
        </main>

        <section className="px-6 sm:px-10 pb-16 sm:pb-24">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 max-w-6xl mx-auto">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <div key={title} className="rounded-xl border border-white/10 bg-white/[0.03] p-5 text-left">
                <span className="flex size-9 items-center justify-center rounded-full bg-primary/20 mb-3">
                  <Icon className="size-4 text-[#3894ff]" />
                </span>
                <h3 className="font-display font-semibold text-sm">{title}</h3>
                <p className="text-white/55 text-sm mt-1.5 leading-relaxed">{body}</p>
              </div>
            ))}
          </div>
        </section>

        <footer className="px-6 sm:px-10 pb-8 text-center text-xs text-white/30">
          © {new Date().getFullYear()} Sailotech. For internal use only.
        </footer>
      </div>
    </div>
  );
}
