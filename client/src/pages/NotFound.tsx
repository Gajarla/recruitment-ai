import { Link } from "wouter";

export default function NotFound() {
  return (
    <div className="text-center py-24">
      <p className="text-eyebrow mb-2">404</p>
      <h1 className="font-display text-2xl font-semibold mb-3">Page not found</h1>
      <Link href="/" className="text-primary underline underline-offset-2">
        Back to Dashboard
      </Link>
    </div>
  );
}
