import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AuthStatus, LookupStatus } from "@zeta/shared";
import { Banner, OptionCard, SetupStep } from "@zeta/ui";
import { useEffect, useState } from "react";
import { IgdbKeyForm } from "../components/IgdbKeyForm.tsx";
import { useNewPassword } from "../components/NewPassword.tsx";
import { api, keys, lookupsQuery, read } from "../lib/api.ts";

const TOTAL = 5;

/** First run: welcome, login choice, game lookups choice, bring my games, done. */
export function Onboarding({ loginEnabled, onDone }: { loginEnabled: boolean; onDone: (to: "/library" | "/import") => void }) {
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [importNext, setImportNext] = useState(false);
  const next = () => setStep((s) => Math.min(s + 1, TOTAL - 1));
  const back = () => setStep((s) => Math.max(s - 1, 0));
  const finish = useMutation({
    mutationFn: () => read<AuthStatus>(api.auth.onboarded.$post()),
    onSuccess: (s) => {
      onDone(importNext ? "/import" : "/library");
      qc.setQueryData(keys.auth, s);
    },
  });
  useEffect(() => {
    document.title = "Set up · ZETA";
  }, []);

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
  if (step === 1) return <LoginStep loginEnabled={loginEnabled} onNext={next} onBack={back} />;
  if (step === 2) return <LookupsStep onNext={next} onBack={back} />;
  if (step === 3) {
    return (
      <SetupStep
        step={3}
        total={TOTAL}
        title="Bring your games"
        description="Already track games somewhere? Import them. You review every match before anything is added."
        onNext={next}
        onBack={back}
      >
        <div role="radiogroup" aria-label="Bring your games" className="flex flex-col gap-3">
          <OptionCard
            icon="plus"
            title="Start fresh"
            description="Add games one by one."
            selected={!importNext}
            onSelect={() => setImportNext(false)}
          />
          <OptionCard
            icon="import"
            title="Import my games"
            description="From a Backloggd-style CSV or any CSV. Steam import can be turned on in Settings."
            selected={importNext}
            onSelect={() => setImportNext(true)}
          />
        </div>
      </SetupStep>
    );
  }
  return (
    <SetupStep
      step={4}
      total={TOTAL}
      title="You're set"
      description="Add a few games, then pick what to play next in Up next. You can change any of this in Settings."
      nextLabel={finish.isPending ? "Saving…" : importNext ? "Import my games" : "Go to my library"}
      nextDisabled={finish.isPending}
      onNext={() => finish.mutate()}
      onBack={back}
    >
      {finish.isError && <Banner tone="warn">{finish.error.message}</Banner>}
    </SetupStep>
  );
}

function LoginStep({ loginEnabled, onNext, onBack }: { loginEnabled: boolean; onNext: () => void; onBack: () => void }) {
  const qc = useQueryClient();
  const [choice, setChoice] = useState<"password" | "off">("password");
  const pw = useNewPassword("Password");
  const save = useMutation({
    mutationFn: () => read<AuthStatus>(api.auth.password.$put({ json: { password: pw.password } })),
    onSuccess: (s) => {
      // Keep setup showing: only "Go to my library" finishes it.
      qc.setQueryData(keys.auth, { ...s, onboarded: false });
      pw.reset();
      onNext();
    },
  });
  const usePassword = choice === "password" && !loginEnabled;

  return (
    <SetupStep
      step={1}
      total={TOTAL}
      title="Login"
      description="Ask for a password, or leave ZETA open on your home network."
      nextLabel={usePassword ? (save.isPending ? "Saving…" : "Set password") : "Continue"}
      nextDisabled={usePassword && (!!pw.problem || save.isPending)}
      onNext={() => (usePassword ? save.mutate() : onNext())}
      onBack={onBack}
    >
      {loginEnabled ? (
        <Banner title="Login is on">A password is already set. Change it any time in Settings.</Banner>
      ) : (
        <div className="flex flex-col gap-4">
          <div role="radiogroup" aria-label="Login" className="flex flex-col gap-3">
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
          </div>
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
          {save.isError && <Banner tone="warn">{save.error.message}</Banner>}
        </div>
      )}
    </SetupStep>
  );
}

function LookupsStep({ onNext, onBack }: { onNext: () => void; onBack: () => void }) {
  const qc = useQueryClient();
  const status = useQuery(lookupsQuery());
  const [choice, setChoice] = useState<"igdb" | "offline">("igdb");
  const setEnabled = useMutation({
    mutationFn: (enabled: boolean) => read<LookupStatus>(api.lookups.enabled.$put({ json: { enabled } })),
    onSuccess: (s) => {
      qc.setQueryData(keys.lookups, s);
      onNext();
    },
  });
  const configured = status.data?.configured ?? false;

  return (
    <SetupStep
      step={2}
      total={TOTAL}
      title="Game info"
      description="Covers, art and time to beat come from IGDB, through this server. Or stay fully offline and add games by hand."
      nextLabel={choice === "igdb" && !configured ? "Add a key later" : "Continue"}
      nextDisabled={setEnabled.isPending}
      onNext={() => setEnabled.mutate(choice === "igdb")}
      onBack={onBack}
    >
      <div className="flex flex-col gap-4">
        <div role="radiogroup" aria-label="Game info" className="flex flex-col gap-3">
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
        </div>
        {choice === "igdb" &&
          (configured ? <Banner title="Key saved">Searches run on this server, never in your browser.</Banner> : <IgdbKeyForm />)}
        {setEnabled.isError && <Banner tone="warn">{setEnabled.error.message}</Banner>}
      </div>
    </SetupStep>
  );
}
