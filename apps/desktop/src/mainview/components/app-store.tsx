import { useCallback, useEffect, useState } from "react";
import { Download, ExternalLink, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, openExternal, revealPath } from "@/lib/api";
import { byGroup, storeApps } from "@/lib/app-store";
import { fail } from "./common";
import type { DevPortalBuild } from "../../shared/contracts";

const size = (bytes?: number) => bytes ? `${(bytes / 1_048_576).toFixed(1)} MB` : "";
const date = (value?: string) => value ? new Date(value).toLocaleDateString() : "";

export function AppStoreView({ onOpenSettings }: { onOpenSettings: () => void }) {
  const [builds, setBuilds] = useState<DevPortalBuild[]>([]);
  const [query, setQuery] = useState("");
  const [platform, setPlatform] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState<Set<string>>(new Set());
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setBuilds(await api("list_dev_portal_builds")); }
    catch (e) { setError(fail(e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function download(build: DevPortalBuild) {
    setDownloading((prev) => new Set(prev).add(build.id));
    try {
      const { path, url } = await api("download_dev_portal_build", { id: build.id });
      if (url) await openExternal(url);
      else if (path) toast.success(`Saved ${build.appName} ${build.version} to Downloads`, { action: { label: "Show", onClick: () => void revealPath(path) } });
    } catch (e) { toast.error(fail(e)); }
    finally { setDownloading((prev) => { const next = new Set(prev); next.delete(build.id); return next; }); }
  }
  function row(build: DevPortalBuild) {
    return <li key={build.id} className="space-y-1">
      <div className="flex items-center gap-2 text-sm">
        <span className="font-medium">{build.version}</span>
        <span className="field-help truncate">{[build.platform, size(build.fileSize), date(build.releasedAt), build.uploadedBy].filter(Boolean).join(" · ")}</span>
        <Button size="sm" variant="outline" className="ml-auto h-7 shrink-0" disabled={downloading.has(build.id)}
          aria-label={`${build.external ? "Open" : "Download"} ${build.appName} ${build.version}`} onClick={() => void download(build)}>
          {build.external ? <ExternalLink className="size-3.5" /> : <Download className="size-3.5" />}
          {downloading.has(build.id) ? "Downloading…" : build.external ? "Open link" : "Download"}
        </Button>
      </div>
      {build.notes && <p className="field-help whitespace-pre-line line-clamp-4">{build.notes}</p>}
    </li>;
  }
  const platforms = [...new Set(builds.map((b) => b.platform))].sort();
  const groups = byGroup(storeApps(builds, query, platform));
  return <div className="page-content page-wide @container space-y-5">
    <header className="flex items-start justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold">App Store</h1>
        <p className="field-help">The latest builds published to Dev Portal.</p>
      </div>
      <Button size="sm" variant="outline" disabled={loading} onClick={() => void load()}>
        <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
      </Button>
    </header>
    <div className="flex flex-wrap items-center gap-2">
      <Input aria-label="Search apps" placeholder="Search apps or versions" className="max-w-xs" value={query} onChange={(e) => setQuery(e.target.value)} />
      {["", ...platforms].map((p) => <Button key={p || "all"} size="sm" variant={platform === p ? "default" : "outline"}
        aria-pressed={platform === p} onClick={() => setPlatform(p)}>{p || "All"}</Button>)}
    </div>
    {error && <div className="space-y-2">
      <p className="form-error" role="alert">{error}</p>
      <Button size="sm" variant="outline" onClick={onOpenSettings}>Open connection settings</Button>
    </div>}
    {loading && !builds.length && <p className="field-help" role="status">Loading builds…</p>}
    {!loading && !error && !groups.length && <p className="field-help">{builds.length ? "No apps match." : "No builds have been published yet."}</p>}
    {groups.map((group) => <section key={group.name} className="space-y-3">
      {(group.name || groups.length > 1) && <h2 className="text-sm font-medium">{group.name || "No group"}</h2>}
      <div className="grid items-start gap-3 @4xl:grid-cols-2">
        {group.items.map((app) => <article key={app.id} className="border border-border rounded-lg p-4 space-y-3 min-w-0">
          <h3 className="text-sm font-semibold truncate">{app.name}</h3>
          <ul className="space-y-3">{app.latest.map(row)}</ul>
          {app.older.length > 0 && <details>
            <summary className="field-help cursor-pointer">Older versions ({app.older.length})</summary>
            <ul className="space-y-3 pt-3">{app.older.map(row)}</ul>
          </details>}
        </article>)}
      </div>
    </section>)}
  </div>;
}
