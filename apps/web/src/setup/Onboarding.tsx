import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { localTimeZone } from "@zeta/shared";
import { Banner, OptionCard, OptionGroup, SetupStep } from "@zeta/ui";
import { useEffect, useRef, useState } from "react";
import { ErrorBanner } from "../components/ErrorBanner.tsx";
import { IgdbKeyForm } from "../components/IgdbKeyForm.tsx";
import { useNewPassword } from "../components/NewPassword.tsx";
import { useSettings } from "../components/settings/useSettings.ts";
import { TimeZoneSelect } from "../components/TimeZoneSelect.tsx";
import { api, authQuery, lookupsQuery, read, writeAnswer } from "../lib/api.ts";
import { useLookupsUpdated } from "../lib/lookups.ts";
import { browserTimeZone, timeIn } from "../lib/timeZone.ts";
import { usePageTitle } from "../lib/usePageTitle.ts";

const TOTAL = 6;

export interface OnboardingProps {
  loginEnabled: boolean;
  /** The password can't be changed in Settings. */
  loginLocked?: boolean;
  /** Opened through Home Assistant, which has a login of its own. */
  viaHomeAssistant?: boolean;
  onDone: (to: "/library" | "/import") => void;
}

/** First run: welcome, login choice, time zone, game lookups choice, bring my games, done. */
export function Onboarding({ loginEnabled, loginLocked, viaHomeAssistant, onDone }: OnboardingProps) {
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [importNext, setImportNext] = useState(false);
  const [timeZone, setTimeZone] = useState<string | null>(null);
  const next = () => setStep((s) => Math.min(s + 1, TOTAL - 1));
  const back = () => setStep((s) => Math.max(s - 1, 0));
  const finish = useMutation({
    mutationFn: () => read(api.auth.onboarded.$post()),
    onSuccess: (s) => {
      onDone(importNext ? "/import" : "/library");
      return writeAnswer(qc, authQuery(), s);
    },
  });
  usePageTitle("Set up");

  // A new step replaces the button that had focus: start from its title, so a screen reader reads it.
  const main = useRef<HTMLElement>(null);
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    main.current?.querySelector("h1")?.focus();
  }, [step]);

  return <main ref={main}>{renderStep()}</main>;

  function renderStep() {
    if (step === 0) {
      return (
        <SetupStep
          step={0}
          total={TOTAL}
          title="Your games, your server"
          description="ZETA keeps your backlog on this machine. No accounts, no ads, no tracking."
          nextLabel="Get started"
          onNext={next}
        />
      );
    }
    if (step === 1) return <LoginStep loginEnabled={loginEnabled} loginLocked={loginLocked} viaHomeAssistant={viaHomeAssistant} onNext={next} onBack={back} />;
    if (step === 2) return <TimeZoneStep picked={timeZone} onChange={setTimeZone} onNext={next} onBack={back} />;
    if (step === 3) return <LookupsStep onNext={next} onBack={back} />;
    if (step === 4) {
      return (
        <SetupStep
          step={4}
          total={TOTAL}
          title="Bring your games"
          description="Already track games somewhere? Import them. You review every match before anything is added."
          onNext={next}
          onBack={back}
        >
          <OptionGroup aria-label="Bring your games">
            <OptionCard icon="plus" title="Start fresh" description="Add games one by one." selected={!importNext} onSelect={() => setImportNext(false)} />
            <OptionCard
              icon="import"
              title="Import my games"
              description="From a Backloggd-style CSV or any CSV. Steam import can be turned on in Settings."
              selected={importNext}
              onSelect={() => setImportNext(true)}
            />
          </OptionGroup>
        </SetupStep>
      );
    }
    return (
      <SetupStep
        step={5}
        total={TOTAL}
        title="You're set"
        description="Add a few games, then pick what to play next in Up next. You can change any of this in Settings."
        nextLabel={finish.isPending ? "Saving…" : importNext ? "Import my games" : "Go to my library"}
        nextDisabled={finish.isPending}
        onNext={() => finish.mutate()}
        onBack={back}
      >
        <ErrorBanner error={finish.error} />
      </SetupStep>
    );
  }
}

type LoginStepProps = Pick<OnboardingProps, "loginEnabled" | "loginLocked" | "viaHomeAssistant"> & { onNext: () => void; onBack: () => void };

function LoginStep({ loginEnabled, loginLocked, viaHomeAssistant, onNext, onBack }: LoginStepProps) {
  const qc = useQueryClient();
  const [choice, setChoice] = useState<"password" | "off">("password");
  const pw = useNewPassword("Password");
  const save = useMutation({
    mutationFn: () => read(api.auth.password.$put({ json: { password: pw.password } })),
    onSuccess: async (s) => {
      // Keep setup showing: only "Go to my library" finishes it.
      await writeAnswer(qc, authQuery(), { ...s, onboarded: false });
      onNext();
    },
  });
  const usePassword = choice === "password" && !loginEnabled;

  return (
    <SetupStep
      step={1}
      total={TOTAL}
      title="Login"
      description={
        viaHomeAssistant
          ? "In Home Assistant, its login is enough. ZETA also has an address of its own: ask for a password there, or leave it open on your home network."
          : "Ask for a password, or leave ZETA open on your home network."
      }
      nextLabel={usePassword ? (save.isPending ? "Saving…" : "Set password") : "Continue"}
      nextDisabled={usePassword && (!!pw.problem || save.isPending)}
      onNext={() => (usePassword ? save.mutate() : onNext())}
      onBack={onBack}
    >
      {loginEnabled ? (
        <Banner title="Login is on">A password is already set.{!loginLocked && " Change it any time in Settings."}</Banner>
      ) : (
        <div className="flex flex-col gap-4">
          <OptionGroup aria-label="Login">
            <OptionCard
              icon="lock"
              title="Use a password"
              description="Recommended. One password for this ZETA."
              selected={choice === "password"}
              onSelect={() => setChoice("password")}
            />
            <OptionCard
              icon="home"
              title="No login"
              description="Only for a trusted home network."
              selected={choice === "off"}
              onSelect={() => setChoice("off")}
            />
          </OptionGroup>
          {choice === "password" ? (
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!pw.problem) save.mutate();
              }}
            >
              {pw.fields}
              {/* Lets Enter submit; the visible button is the step's Next. */}
              <button type="submit" hidden />
            </form>
          ) : (
            <Banner tone="warn">Anyone who can reach this server on your network can open and change your library.</Banner>
          )}
          <ErrorBanner error={save.error} />
        </div>
      )}
    </SetupStep>
  );
}

interface TimeZoneStepProps {
  /** Null until one is picked here. */
  picked: string | null;
  onChange: (timeZone: string) => void;
  onNext: () => void;
  onBack: () => void;
}

/**
 * Starts on this device's time zone, so most people only press Continue. A
 * zone the server already has (saved before a reload, or from TZ) comes first;
 * UTC doesn't count, as that is what a server without one says.
 */
function TimeZoneStep({ picked, onChange, onNext, onBack }: TimeZoneStepProps) {
  const { settings, save } = useSettings();
  const server = settings.data?.timeZone;
  const timeZone = picked ?? (server && server !== "UTC" ? browserTimeZone(server) : localTimeZone());
  const time = timeIn(timeZone);
  return (
    <SetupStep
      step={2}
      total={TOTAL}
      title="Time zone"
      description="Puts your play on the right day and runs backups at night."
      nextLabel={save.isPending ? "Saving…" : "Continue"}
      nextDisabled={settings.isPending || save.isPending}
      onNext={() => save.mutate({ timeZone }, { onSuccess: onNext })}
      onBack={onBack}
    >
      <div className="flex flex-col gap-3">
        {!settings.isPending && <TimeZoneSelect aria-label="Time zone" value={timeZone} onValueChange={onChange} disabled={save.isPending} />}
        {!settings.isPending && time && <p className="text-small text-muted">It's {time} there now.</p>}
        <ErrorBanner error={save.error} />
      </div>
    </SetupStep>
  );
}

function LookupsStep({ onNext, onBack }: { onNext: () => void; onBack: () => void }) {
  const lookupsUpdated = useLookupsUpdated();
  const status = useQuery(lookupsQuery());
  const [choice, setChoice] = useState<"igdb" | "offline">("igdb");
  const setEnabled = useMutation({
    mutationFn: (enabled: boolean) => read(api.lookups.enabled.$put({ json: { enabled } })),
    onSuccess: async (s) => {
      await lookupsUpdated(s);
      onNext();
    },
  });
  const configured = status.data?.configured ?? false;

  return (
    <SetupStep
      step={3}
      total={TOTAL}
      title="Game info"
      description="Covers, art and time to beat come from IGDB, through this server. Or stay fully offline and add games by hand."
      nextLabel={choice === "igdb" && !configured ? "Add a key later" : "Continue"}
      nextDisabled={setEnabled.isPending}
      onNext={() => setEnabled.mutate(choice === "igdb")}
      onBack={onBack}
    >
      <div className="flex flex-col gap-4">
        <OptionGroup aria-label="Game info">
          <OptionCard
            icon="search"
            title="Look up games"
            description="Recommended. Needs a free IGDB key (a Twitch app)."
            selected={choice === "igdb"}
            onSelect={() => setChoice("igdb")}
          />
          <OptionCard
            icon="offline"
            title="Fully offline"
            description="Nothing leaves your network. Add games and covers by hand."
            selected={choice === "offline"}
            onSelect={() => setChoice("offline")}
          />
        </OptionGroup>
        {choice === "igdb" && (configured ? <Banner title="Key saved">Searches run on this server, never in your browser.</Banner> : <IgdbKeyForm />)}
        <ErrorBanner error={setEnabled.error} />
      </div>
    </SetupStep>
  );
}
