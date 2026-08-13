import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search, ShieldAlert, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { ROLE_LABELS, type UserRole } from "@/lib/auth-api";
import { trackerApi, type TrackerUser } from "@/lib/tracker-api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const ROLES: UserRole[] = ["admin", "hr", "recruiter_eu", "recruiter_usa", "recruiter_ind"];

function NewUserDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("recruiter_eu");

  const create = useMutation({
    mutationFn: () => trackerApi.createUser({ email, password, name, role }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      toast.success("User created");
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display">New User</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="mb-1.5">Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <Label className="mb-1.5">Email</Label>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <Label className="mb-1.5">Temporary Password</Label>
            <Input type="text" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Share this with the user directly" />
          </div>
          <div>
            <Label className="mb-1.5">Role</Label>
            <Select value={role} onValueChange={(v) => setRole(v as UserRole)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {ROLES.map((r) => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={() => create.mutate()} disabled={!email || !name || !password || create.isPending} className="w-full">
            Create User
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function UserRow({ user }: { user: TrackerUser }) {
  const queryClient = useQueryClient();
  const { user: me } = useAuth();
  const [editingRole, setEditingRole] = useState(false);
  const [role, setRole] = useState(user.role);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [newPassword, setNewPassword] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["users"] });

  const saveRole = useMutation({
    mutationFn: () => trackerApi.updateUser(user.id, { role }),
    onSuccess: () => {
      setEditingRole(false);
      invalidate();
      toast.success("Role updated");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const resetPassword = useMutation({
    mutationFn: () => trackerApi.updateUser(user.id, { password: newPassword }),
    onSuccess: () => {
      setResettingPassword(false);
      setNewPassword("");
      toast.success("Password reset");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const remove = useMutation({
    mutationFn: () => trackerApi.deleteUser(user.id),
    onSuccess: () => {
      invalidate();
      toast.success("User deleted");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <TableRow>
      <TableCell className="whitespace-nowrap">
        <p className="font-medium">{user.name}</p>
        <p className="text-xs text-muted-foreground">{user.email}</p>
      </TableCell>
      <TableCell>
        {editingRole ? (
          <div className="flex items-center gap-2">
            <Select value={role} onValueChange={(v) => setRole(v as UserRole)}>
              <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                {ROLES.map((r) => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button size="sm" onClick={() => saveRole.mutate()} disabled={saveRole.isPending}>Save</Button>
          </div>
        ) : (
          <button onClick={() => setEditingRole(true)} className="text-left">
            <Badge variant="outline">{ROLE_LABELS[user.role]}</Badge>
          </button>
        )}
      </TableCell>
      <TableCell>
        {resettingPassword ? (
          <div className="flex items-center gap-2">
            <Input
              type="text"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password"
              className="w-40"
            />
            <Button size="sm" onClick={() => resetPassword.mutate()} disabled={!newPassword || resetPassword.isPending}>
              Save
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setResettingPassword(true)}>
            Reset password
          </Button>
        )}
      </TableCell>
      <TableCell>
        {me?.id !== user.id && (
          <button
            className="text-muted-foreground hover:text-destructive"
            onClick={() => window.confirm(`Delete ${user.name}? This cannot be undone.`) && remove.mutate()}
            aria-label="Delete user"
          >
            <Trash2 className="size-3.5" />
          </button>
        )}
      </TableCell>
    </TableRow>
  );
}

export default function Users() {
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState("");
  const { data: users, isLoading } = useQuery({ queryKey: ["users"], queryFn: trackerApi.users });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users ?? [];
    return (users ?? []).filter((u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
  }, [users, search]);

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight flex items-center gap-2">
            <ShieldAlert className="size-6 text-gold" /> User Management
          </h1>
          <p className="text-sm text-muted-foreground mt-1">Manage system access and roles.</p>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus className="size-4" /> Add User
        </Button>
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between gap-4 flex-wrap space-y-0">
          <CardTitle className="font-display text-base">System Users</CardTitle>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search users…" className="pl-8" />
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>User</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Password</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((u) => <UserRow key={u.id} user={u} />)}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {creating && <NewUserDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
