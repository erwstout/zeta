import { errorMessage, type LibraryViewSetting, type ThemeSetting } from "@zeta/shared";
import { Banner, Button, ChipGroup, parseTheme, SectionHeader, SettingRow, useTheme } from "@zeta/ui";
import { useState } from "react";
import { useSettings } from "./useSettings.ts";

const views: { value: LibraryViewSetting; label: string }[] = [
  { value: "grid", label: "Covers" },
  { value: "list", label: "List" },
];

/** Default library view and the theme (ZETA Default, or a pasted theme JSON). */
export function DisplaySettings() {
  const { settings, save } = useSettings();
  const { theme } = useTheme();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const custom = settings.data?.theme != null;

  const applyTheme = () => {
    let parsed: ThemeSetting;
    try {
      // Unknown keys and unsafe values are dropped here.
      parsed = parseTheme(text);
    } catch (err) {
      setParseError(err instanceof SyntaxError ? "That isn't valid JSON" : errorMessage(err));
      return;
    }
    setParseError(null);
    save.mutate({ theme: parsed }, { onSuccess: () => setEditing(false) });
  };

  return (
    <section className="flex flex-col gap-3">
      <SectionHeader title="Display" />
      <div className="flex flex-col divide-y divide-line rounded-xl bg-surface px-4">
        <SettingRow
          title="Library view"
          hint="How the library opens."
          trailing={
            <ChipGroup
              aria-label="Library view"
              options={views}
              value={settings.data?.libraryView ?? null}
              onChange={(libraryView) => save.mutate({ libraryView })}
              wrap
            />
          }
        />
        <SettingRow
          title="Theme"
          hint={custom ? `${theme.name} (custom)` : "ZETA Default"}
          trailing={
            editing ? undefined : (
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    setText(JSON.stringify(custom ? settings.data?.theme : theme, null, 2));
                    setParseError(null);
                    setEditing(true);
                  }}
                >
                  Customize
                </Button>
                {custom && (
                  <Button size="sm" disabled={save.isPending} onClick={() => save.mutate({ theme: null })}>
                    Reset
                  </Button>
                )}
              </div>
            )
          }
        />
        {editing && (
          <div className="flex flex-col gap-3 py-4">
            <p className="text-small text-muted">
              Paste or edit a theme. Colors only: anything that could load from the internet is dropped.
            </p>
            <textarea
              aria-label="Theme JSON"
              value={text}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
              rows={12}
              className="w-full rounded-lg border border-line bg-bg p-3 font-mono text-small text-fg outline-none focus:border-accent"
            />
            {parseError && <Banner tone="warn">{parseError}</Banner>}
            <div className="flex gap-2">
              <Button variant="primary" size="sm" disabled={save.isPending} onClick={applyTheme}>Apply theme</Button>
              <Button size="sm" onClick={() => setEditing(false)}>Cancel</Button>
            </div>
          </div>
        )}
      </div>
      {save.isError && <Banner tone="warn">{save.error.message}</Banner>}
    </section>
  );
}
