import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Settings as SettingsIcon, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { trackerApi } from "@/lib/tracker-api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";

/** Reads a File into a raw base64 string (no data: prefix) — same encoding app_settings.logo_base64
 *  is stored/expected in server-side. */
async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

const OPENAI_MODELS = [
  { value: "gpt-5", label: "GPT-5 (recommended)" },
  { value: "gpt-4o", label: "GPT-4o" },
  { value: "gpt-4o-mini", label: "GPT-4o mini (fastest/cheapest)" },
];

/** A plain button-based pill toggle styled to match shadcn's Switch — avoids adding a new
 *  @radix-ui/react-switch dependency for a single on/off control. */
function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors mt-0.5 ${checked ? "bg-gold" : "bg-muted-foreground/30"}`}
    >
      <span className={`inline-block size-3.5 transform rounded-full bg-white shadow transition-transform ${checked ? "translate-x-[18px]" : "translate-x-1"}`} />
    </button>
  );
}

const HR_PERMISSION_FIELDS = [
  { key: "viewRatesMargins", dbKey: "view_rates_margins", label: "View commercial rates & margins", help: "Allow HR to see resource/customer rates and margin data." },
  { key: "downloadResumes", dbKey: "download_resumes", label: "Download candidate resumes", help: "Allow HR to download resume files (original and Sailotech-branded) from candidate profiles." },
  { key: "overrideAiDecisions", dbKey: "override_ai_decisions", label: "Override AI screening decisions", help: "Allow HR to manually override AI-determined screening outcomes." },
  { key: "createJds", dbKey: "create_jds", label: "Create and publish Job Descriptions", help: "Allow HR to create, edit, and publish JD Library entries." },
] as const;

export default function Settings() {
  const queryClient = useQueryClient();
  const { data: settings, isLoading: settingsLoading } = useQuery({ queryKey: ["settings"], queryFn: trackerApi.settings });
  const { data: permissions, isLoading: permsLoading } = useQuery({ queryKey: ["hr-permissions"], queryFn: trackerApi.hrPermissions });

  const [model, setModel] = useState("gpt-5");
  const [sessionHours, setSessionHours] = useState("168");
  const [maxUploadMb, setMaxUploadMb] = useState("1");
  const [defaultCurrency, setDefaultCurrency] = useState("USD");

  useEffect(() => {
    if (settings) {
      setModel(settings.openai_model);
      setSessionHours(String(settings.session_timeout_hours));
      setMaxUploadMb(String(settings.max_upload_mb));
      setDefaultCurrency(settings.default_currency);
    }
  }, [settings]);

  const saveSettings = useMutation({
    mutationFn: () =>
      trackerApi.updateSettings({
        openaiModel: model,
        sessionTimeoutHours: Number(sessionHours) || 168,
        maxUploadMb: Number(maxUploadMb) || 1,
        defaultCurrency,
      }),
    onSuccess: () => {
      toast.success("Settings saved");
      queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const logoInputRef = useRef<HTMLInputElement>(null);
  const saveLogo = useMutation({
    mutationFn: (data: { logoBase64: string | null; logoMime: string | null }) => trackerApi.updateSettings(data),
    onSuccess: () => {
      toast.success("Logo updated");
      queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const [defaultInterviewPrompt, setDefaultInterviewPrompt] = useState("");
  useEffect(() => {
    if (settings) setDefaultInterviewPrompt(settings.default_interview_prompt ?? "");
  }, [settings]);
  const saveDefaultInterviewPrompt = useMutation({
    mutationFn: () => trackerApi.updateSettings({ defaultInterviewPrompt }),
    onSuccess: () => {
      toast.success("Default Interview Instructions saved");
      queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const togglePermission = useMutation({
    mutationFn: (data: Partial<Record<(typeof HR_PERMISSION_FIELDS)[number]["key"], boolean>>) => trackerApi.updateHrPermissions(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["hr-permissions"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight flex items-center gap-2">
          <SettingsIcon className="size-6 text-gold" /> System Settings
        </h1>
        <p className="text-sm text-muted-foreground mt-1">Platform configuration and HR permission controls.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-base">AI Model Configuration</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {settingsLoading ? (
            <Skeleton className="h-16 w-full" />
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                Select the OpenAI model used for resume extraction, profile parsing, and JD-candidate matching.
                Takes effect on the very next AI call — no restart needed.
              </p>
              <div className="flex items-center gap-3 flex-wrap">
                <Select value={model} onValueChange={setModel}>
                  <SelectTrigger className="w-64"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {OPENAI_MODELS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                  </SelectContent>
                </Select>
                <span className="text-xs text-muted-foreground">Active model: {settings?.openai_model}</span>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-base">Branding</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {settingsLoading ? (
            <Skeleton className="h-16 w-full" />
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                The logo shown on server-generated documents (currently the Sailotech Resume export). Stored in the
                database, not a file on disk, so it survives a redeploy and can be swapped here any time.
              </p>
              <div className="flex items-center gap-4">
                <div className="flex size-16 items-center justify-center rounded-lg border border-border/60 bg-muted/30 p-2">
                  {settings?.logo_base64 ? (
                    <img
                      src={`data:${settings.logo_mime || "image/png"};base64,${settings.logo_base64}`}
                      alt="Sailotech logo"
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-muted-foreground text-center">No logo</span>
                  )}
                </div>
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const base64 = await fileToBase64(file);
                    saveLogo.mutate({ logoBase64: base64, logoMime: file.type });
                    e.target.value = "";
                  }}
                />
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => logoInputRef.current?.click()} disabled={saveLogo.isPending}>
                    <Upload className="size-3.5" /> Upload Logo
                  </Button>
                  {settings?.logo_base64 && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => saveLogo.mutate({ logoBase64: null, logoMime: null })}
                      disabled={saveLogo.isPending}
                    >
                      <Trash2 className="size-3.5" /> Remove
                    </Button>
                  )}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">PNG or JPEG, square or wide works best. Max 1 MB.</p>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-base">Default Interview Instructions</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {settingsLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                The starting text every new Position's "Interview Instructions" box is pre-filled with. Each position
                still stores and can edit its own copy from that point on — this only controls what a brand-new
                position starts with.
              </p>
              <Textarea
                value={defaultInterviewPrompt}
                onChange={(e) => setDefaultInterviewPrompt(e.target.value)}
                rows={8}
                className="font-mono text-xs"
              />
              <Button onClick={() => saveDefaultInterviewPrompt.mutate()} disabled={saveDefaultInterviewPrompt.isPending}>
                Save Default Prompt
              </Button>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-base">HR Role Permissions</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1">
          <p className="text-sm text-muted-foreground mb-3">Control what HR-role users can access and perform.</p>
          {permsLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            HR_PERMISSION_FIELDS.map((f) => {
              const checked = permissions ? Boolean(permissions[f.dbKey as keyof typeof permissions]) : true;
              return (
                <div key={f.key} className="flex items-start justify-between gap-3 py-2.5 border-b border-border/60 last:border-0">
                  <div>
                    <p className="text-sm font-medium">{f.label}</p>
                    <p className="text-xs text-muted-foreground">{f.help}</p>
                  </div>
                  <Toggle checked={checked} onChange={(v) => togglePermission.mutate({ [f.key]: v })} />
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-display text-base">Platform Configuration</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {settingsLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <Label className="mb-1.5">Default Currency</Label>
                  <Input value={defaultCurrency} onChange={(e) => setDefaultCurrency(e.target.value.toUpperCase())} maxLength={3} />
                </div>
                <div>
                  <Label className="mb-1.5">Session Timeout (hours)</Label>
                  <Input type="number" min={1} value={sessionHours} onChange={(e) => setSessionHours(e.target.value)} />
                </div>
                <div>
                  <Label className="mb-1.5">Max Upload Size (MB)</Label>
                  <Input type="number" min={1} max={10} value={maxUploadMb} onChange={(e) => setMaxUploadMb(e.target.value)} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Session timeout applies to newly-issued logins. Max upload size is capped at 10 MB (a hard server-side ceiling).
              </p>
              <Button onClick={() => saveSettings.mutate()} disabled={saveSettings.isPending}>
                Save Settings
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
