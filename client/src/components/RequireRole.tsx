import { ShieldAlert } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import type { UserRole } from "@/lib/auth-api";

/**
 * Route-level guard mirroring the server's own role checks — hiding a nav link isn't access
 * control, so every screen gated on the server is gated here too (not just Users/Lists, which
 * already had their own inline version of this before the Admin role existed).
 */
export function RequireRole({
  roles,
  message,
  children,
}: {
  roles: UserRole[];
  message?: string;
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  if (!user || !roles.includes(user.role)) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center gap-3">
        <ShieldAlert className="size-8 text-muted-foreground" />
        <p className="font-display text-lg font-semibold">Access restricted</p>
        <p className="text-sm text-muted-foreground max-w-sm">
          {message ?? "Your role doesn't have access to this screen."}
        </p>
      </div>
    );
  }
  return <>{children}</>;
}
