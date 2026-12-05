"use client";

import { useEffect, useRef, useState } from "react";

type Job = {
  id: string;
  status: string;
  externalPostUrl?: string | null;
  errorCode?: string | null;
};
type Connection = { id: string; provider: string; channel: string; status: string; displayName?: string; username?: string };
const pending = new Set(["queued", "scheduled", "processing"]);
const jobStatus: Record<string, string> = {
  queued: "Zur Veröffentlichung vorgemerkt",
  scheduled: "Eingeplant",
  processing: "Wird veröffentlicht",
  published: "Veröffentlicht",
  failed: "Veröffentlichung fehlgeschlagen",
  cancelled: "Veröffentlichung abgebrochen",
};

export default function MetaImagePublish({ listingId, imageId, caption, platform }: {
  listingId: string; imageId?: string; caption: string; platform: "Facebook" | "Instagram";
}) {
  const [enabled, setEnabled] = useState(false);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [selected, setSelected] = useState("");
  const [job, setJob] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    const host = window.location.hostname;
    const environment = host === "localhost" || host === "127.0.0.1" || host.endsWith(".vercel.app") ? "test" : "production";
    const options = { signal: controller.signal, cache: "no-store" as const };
    const refresh = () => Promise.all([
      fetch("/api/social-publish-jobs?limit=1", options).then(response => response.json()),
      fetch(`/api/social-connections?environment=${environment}`, options).then(response => response.json()),
    ]).then(([jobs, data]) => {
      setEnabled(jobs.capabilities?.metaImagePublishing === true);
      setConnections(data.connections ?? []);
    }).catch(() => {});
    void refresh();
    window.addEventListener("meta-connections-changed", refresh);
    return () => {
      window.removeEventListener("meta-connections-changed", refresh);
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (!job || !pending.has(job.status)) return;
    const controller = new AbortController();
    const timer = window.setInterval(async () => {
      try {
        const response = await fetch("/api/social-publish-jobs?limit=100", { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        const current = data.jobs?.find((item: Job) => item.id === job.id);
        if (current) setJob(current);
      } catch {
        // The recorded job remains authoritative while the status request is unavailable.
      }
    }, 3000);
    return () => { window.clearInterval(timer); controller.abort(); };
  }, [job]);

  const targets = connections.filter(connection =>
    connection.provider === "meta" && connection.status === "verified" &&
    connection.channel === (platform === "Facebook" ? "facebook_page" : "instagram_business")
  );
  const target = targets.find(connection => connection.id === selected) ?? targets[0];
  if (!enabled) return null;
  if (!target) return <p className="mt-4 text-sm text-slate-300">Verbinde zuerst ein {platform}-Konto im Bereich Kanäle.</p>;

  async function publish() {
    if (!imageId || !target || inFlight.current ||
        !window.confirm(`Dieses Bild mit dem angezeigten Text auf ${platform} veröffentlichen?`)) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/social-publish-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          connectionId: target.id, listingId, imageId, caption, confirmed: true,
          mediaPayload: [{ type: "image" }],
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.job) throw new Error(data.error);
      setJob(data.job);
    } catch (cause) {
      setError(cause instanceof Error && cause.message === "META_LISTING_IMAGE_NOT_FOUND"
        ? "Wähle ein gespeichertes JPEG-Objektbild bis 8 MB."
        : "Der Auftrag konnte nicht bestätigt werden. Prüfe das verbundene Konto oder versuche es erneut.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="mt-5 space-y-3 rounded-xl border border-slate-700 p-4">
      <label className="block text-sm text-slate-200">
        {platform}-Ziel
        <select value={target.id} onChange={event => setSelected(event.target.value)}
          className="mt-2 block w-full rounded-lg border border-slate-600 bg-slate-950 p-2">
          {targets.map(connection => <option key={connection.id} value={connection.id}>
            {connection.displayName || connection.username || platform}
          </option>)}
        </select>
      </label>
      <button type="button" onClick={() => void publish()}
        disabled={!imageId || !caption.trim() || caption.length > 2200 || busy || Boolean(job && pending.has(job.status))}
        className="w-full rounded-lg bg-amber-400 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">
        Auf {platform} veröffentlichen
      </button>
      <div aria-live="polite" className="text-sm text-slate-200">
        {error && <p>{error}</p>}
        {job && <p>{jobStatus[job.status] ?? job.status}</p>}
        {job?.status === "failed" && ["META_PERMISSION_REQUIRED", "META_CREDENTIAL_EXPIRED"].includes(job.errorCode ?? "") &&
          <p>Verbinde den Kanal erneut, um die Meta-Berechtigungen zu erneuern.</p>}
        {job?.status === "published" && job.externalPostUrl &&
          <a href={job.externalPostUrl} target="_blank" rel="noreferrer" className="underline">Beitrag öffnen</a>}
      </div>
    </section>
  );
}
