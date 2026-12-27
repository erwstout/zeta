import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { UpdateStatus } from "@zeta/shared";
import { Banner, Button, SettingRow, useToast } from "@zeta/ui";
import { useEffect, useRef, useState } from "react";
import { api, healthQuery, read, updatesQuery, writeAnswer } from "../../lib/api.ts";
import { formatDate, formatDateTime } from "../../lib/format.ts";
import { useLateError } from "../../lib/useLateError.ts";
import { useSaveError } from "../../lib/useSaveError.ts";
import { ErrorBanner } from "../ErrorBanner.tsx";
import { PartFailed } from "../QueryView.tsx";
import { Rows, Section } from "../Section.tsx";
import { SwitchRow } from "../SwitchRow.tsx";

const PRIVACY = "Asks GitHub for the newest ZETA release once a day, so GitHub sees your server's IP address. Nothing about your library is sent.";

/** What to run on the server when ZETA can't update itself. */
export const MANUAL_STEPS = "docker compose pull\ndocker compose up -d";

/** Timings while an update runs. Tests shorten them. */
export const updateTiming = {
  /** How often to look for the server coming back. */
  pollMs: 2000,
  /** How long "Updated" shows before the page reloads. */
  reloadMs: 1500,
  /** Give up waiting after this (pulling on a Pi can be slow). */
  waitLimitMs: 15 * 60 * 1000,
};

/** Reloads the page to load the new version's web app. Swappable in tests (jsdom can't reload). */
export const page = { reload: () => window.location.reload() };

/** Update checks and updating, just above About. */
export function UpdateSettings() {
  const qc = useQueryClient();
  const toast = useToast();
  /** Set while an update runs: the version it started from. */
  const [from, setFrom] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  /** The server went away while updating (Watchtower stopped it). */
  const [sawRestart, setSawRestart] = useState(false);
  /** Why the last update didn't take, when the server couldn't say (it restarted). */
  const [stuck, setStuck] = useState<string | null>(null);
  const waiting = from !== null;

  // While updating, ask often and don't retry: a failed call means the server is restarting.
  const polling = waiting ? { refetchInterval: updateTiming.pollMs, retry: false } : {};
  const updates = useQuery({ ...updatesQuery(), ...polling });
  const health = useQuery({ ...healthQuery(), ...polling });

  const save = (s: UpdateStatus) => writeAnswer(qc, updatesQuery(), s);
  const check = useMutation({ mutationFn: () => read(api.updates.check.$post()), onSuccess: save });
  const auto = useMutation({
    mutationFn: (enabled: boolean) => read(api.updates["auto-check"].$put({ json: { enabled } })),
    onSuccess: save,
    onError: useLateError("Couldn't save"),
  });
  const apply = useMutation({
    mutationFn: () => read(api.updates.apply.$post()),
    onSuccess: async (s) => {
      await save(s);
      setConfirming(false);
      setTimedOut(false);
      setStuck(null);
      setFrom(s.current);
    },
    onError: useLateError("Couldn't update ZETA"),
  });
  const error = useSaveError(check, auto, apply);

  const s = updates.data;
  // Started earlier: I left this page, or reloaded it, or it was another device. Follow it from here.
  const running = s?.job.state === "backing-up" || s?.job.state === "updating" ? s.current : null;
  useEffect(() => {
    if (running !== null) setFrom((f) => f ?? running);
  }, [running]);
  const down = waiting && (updates.isError || health.isError || (!!health.data && health.data.status !== "ok"));
  useEffect(() => {
    if (down) setSawRestart(true);
  }, [down]);
  const newVersion = health.data?.status === "ok" && waiting && health.data.version !== from ? health.data.version : null;
  // A new server process has no job: back on the same version means nothing was installed.
  const cameBackOld = waiting && !newVersion && s?.job.state === "idle" && s.current === from && sawRestart;
  // Kept by the server until the next try, so it shows after a reload too.
  const failed = s?.job.state === "failed" ? s.job.error : stuck;

  useEffect(() => {
    if (cameBackOld) setStuck(`ZETA restarted but is still on ${from}. Check that Watchtower can pull the new image (see the update guide).`);
    if (cameBackOld || (waiting && failed)) {
      setFrom(null);
      setSawRestart(false);
    }
  }, [cameBackOld, from, waiting, failed]);

  // Back on a new version: load its web app.
  useEffect(() => {
    if (!newVersion) return;
    toast({ text: `Updated to ${newVersion}` });
    const t = setTimeout(() => page.reload(), updateTiming.reloadMs);
    return () => clearTimeout(t);
  }, [newVersion, toast]);

  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => setTimedOut(true), updateTiming.waitLimitMs);
    return () => clearTimeout(t);
  }, [waiting]);

  const progress = !waiting
    ? null
    : newVersion
      ? `Updated to ${newVersion}. Reloading…`
      : down
        ? "Restarting ZETA…"
        : s?.job.state === "backing-up"
          ? "Backing up your data…"
          : `Downloading ${s?.job.target ?? "the update"}. ZETA restarts when it's ready…`;

  return (
    <Section title="Updates">
      {!waiting && <PartFailed title="Couldn't load update info" query={updates} />}
      <Rows>
        <SettingRow
          title="Version"
          hint={versionHint(s)}
          trailing={
            <Button size="sm" icon="refresh" disabled={!s || check.isPending || waiting} onClick={() => check.mutate()}>
              {check.isPending ? "Checking…" : "Check now"}
            </Button>
          }
        />
        {progress && (
          <div className="py-4">
            <Banner title={progress}>This page reloads on its own when ZETA is back.</Banner>
          </div>
        )}
        {!waiting && s?.available && s.latest && (
          <div className="flex flex-col gap-3 py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="font-semibold">{s.latest.name}</div>
              <a href={s.latest.url} target="_blank" rel="noreferrer" className="text-small font-semibold text-accent">
                Release notes on GitHub
              </a>
            </div>
            {s.latest.notes && (
              // Plain text: the notes come from outside, so they are never rendered as HTML.
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-bg p-3 font-body text-small text-muted">{s.latest.notes}</pre>
            )}
            {s.method === "watchtower" ? (
              confirming ? (
                <Banner tone="warn" title={`Update to ${s.latest.version}?`}>
                  <p>ZETA backs up your data first, then restarts on the new version. It's offline for a minute or two.</p>
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" variant="primary" disabled={apply.isPending} onClick={() => apply.mutate()}>
                      Update now
                    </Button>
                    <Button size="sm" onClick={() => setConfirming(false)}>
                      Cancel
                    </Button>
                  </div>
                </Banner>
              ) : (
                <div>
                  <Button size="sm" variant="primary" onClick={() => setConfirming(true)}>
                    Update to {s.latest.version}
                  </Button>
                </div>
              )
            ) : s.method === "home-assistant" ? (
              <p className="text-small text-muted">
                Update ZETA in Home Assistant, under Settings → Apps → ZETA. A new version can take a few hours to show up there.
              </p>
            ) : (
              <ManualSteps />
            )}
          </div>
        )}
        <SwitchRow
          title="Check daily"
          hint={s?.autoCheck ? PRIVACY : `Off by default. ${PRIVACY}`}
          checked={s?.autoCheck ?? false}
          disabled={!s || auto.isPending}
          onChange={(on) => auto.mutate(on)}
        />
      </Rows>
      {timedOut && !newVersion && (
        <Banner tone="warn" title="ZETA hasn't come back yet" action={{ label: "Reload", onClick: () => page.reload() }}>
          Check Watchtower's logs on your server. Your data was backed up before the update started.
        </Banner>
      )}
      {failed && (
        <Banner tone="warn" title="Update failed">
          {failed}
        </Banner>
      )}
      <ErrorBanner error={error} />
    </Section>
  );
}

function versionHint(s: UpdateStatus | undefined): string {
  if (!s) return "…";
  const current = s.current === "dev" ? "a development build" : s.current;
  const checked = s.checkedAt ? ` Checked ${formatDateTime(s.checkedAt)}.` : " Not checked yet.";
  if (s.checkError) return `You're on ${current}. ${s.checkError}`;
  if (s.available && s.latest) {
    const out = s.latest.publishedAt ? ` (out ${formatDate(s.latest.publishedAt)})` : "";
    return `You're on ${current}. ${s.latest.version} is available${out}.`;
  }
  if (s.latest && s.current !== "dev") return `You're on ${current}, the newest version.${checked}`;
  return `You're on ${current}.${checked}`;
}

/** Copy-paste update steps, for servers without Watchtower. */
function ManualSteps() {
  const toast = useToast();
  const steps = useRef<HTMLPreElement>(null);
  const copy = async () => {
    try {
      // Throws on plain http, where browsers leave the clipboard out. Most home servers are.
      await navigator.clipboard.writeText(MANUAL_STEPS);
      toast({ text: "Copied" });
    } catch {
      if (steps.current) window.getSelection()?.selectAllChildren(steps.current);
      toast({ text: "Your browser doesn't allow copying here. The text is selected: copy it from there." });
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <p className="text-small text-muted">
        Run this in the folder with ZETA's docker-compose.yml. Your data stays in its volume. To update from here instead, see{" "}
        <Link to="/guides/$slug" params={{ slug: "updating" }} className="font-semibold text-accent">
          the update guide
        </Link>
        .
      </p>
      <pre ref={steps} className="overflow-auto rounded-lg bg-bg p-3 font-mono text-small">
        {MANUAL_STEPS}
      </pre>
      <div>
        <Button size="sm" onClick={() => void copy()}>
          Copy
        </Button>
      </div>
    </div>
  );
}
