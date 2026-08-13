import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Link } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { BrandBackground } from "@/components/BrandBackground";

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await login(email, password);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen relative flex items-center justify-center overflow-hidden bg-[#0b0f14] p-4">
      <BrandBackground variant="subtle" />

      <Link
        href="/"
        className="absolute top-6 left-6 inline-flex items-center gap-1.5 text-sm text-white/50 hover:text-white/80 transition-colors"
      >
        <ArrowLeft className="size-4" /> Back
      </Link>

      <div className="w-full max-w-sm relative">
        <div className="flex flex-col items-center gap-3 mb-8">
          <img src="/sailotech-logo.svg" alt="Sailotech" className="h-14 w-auto" />
          <p className="text-xs uppercase tracking-[0.14em] text-white/50 mt-0.5">Recruitment Submission Portal</p>
        </div>

        <form onSubmit={submit} className="bg-card rounded-xl border border-border shadow-panel p-6 space-y-4">
          <div>
            <Label className="mb-1.5">Email</Label>
            <Input
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@sailotech.com"
              required
            />
          </div>
          <div>
            <Label className="mb-1.5">Password</Label>
            <Input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="submit" variant="gold" className="w-full" disabled={loading}>
            {loading ? <Spinner className="size-4" /> : "Sign in"}
          </Button>
        </form>
      </div>
    </div>
  );
}
