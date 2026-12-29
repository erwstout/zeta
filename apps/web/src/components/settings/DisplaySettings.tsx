import { errorMessage, type LibraryViewSetting, type ThemeSetting } from "@zeta/shared";
import {
  Banner,
  Button,
  ChipGroup,
  parseThemeOverrides,
  resolveTheme,
  SettingRow,
  shippedThemeId,
  Textarea,
  type ThemeId,
  themeIds,
  themes,
  useToast,
} from "@zeta/ui";
import { useState } from "react";
import { ErrorBanner } from "../ErrorBanner.tsx";
import { useReturnFocus } from "../../lib/useReturnFocus.ts";
import { useSettings } from "./useSettings.ts";
import { PartFailed } from "../QueryView.tsx";
import { Rows, Section } from "../Section.tsx";

const views: { value: LibraryViewSetting; label: string }[] = [
  { value: "grid", label: "Covers" },
  { value: "list", label: "List" },
];

const shipped: { value: ThemeId | "custom"; label: string }[] = themeIds.map((id) => ({ value: id, label: themes[id].name }));

/** Default library view and the theme (one ZETA ships with, or a pasted theme JSON). */
export function DisplaySettings() {
  const { settings, save } = useSettings();
  const [editing, setEditing] = useState(false);
  const customize = useReturnFocus(editing);
  const [text, setText] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const toast = useToast();
  // A tap shows at once, while its save is still on its way.
  const pending = save.isPending ? save.variables.theme : undefined;
  const saved = pending !== undefined ? pending : settings.data?.theme;
  const picked = settings.data ? (shippedThemeId(saved) ?? "custom") : null;

  const pick = (id: ThemeId | "custom") => {
    if (id === picked || id === "custom") return;
    setEditing(false);
    const mine = picked === "custom" ? saved : null;
    save.mutateAsync({ theme: id === "zeta" ? null : { base: id } }).then(
      // My own theme isn't kept anywhere else. Not mutate()'s onSuccess: that is skipped once I've left the page.
      () => mine && toast({ text: `Switched to ${themes[id].name}`, action: { label: "Undo", onClick: () => save.mutate({ theme: mine }) } }),
      // Shown below, or in a toast (useSettings).
      () => {},
    );
  };

  const applyTheme = () => {
    let parsed: ThemeSetting;
    try {
      // Unknown keys and unsafe values are dropped here.
      parsed = parseThemeOverrides(text);
    } catch (err) {
      setParseError(err instanceof SyntaxError ? "That isn't valid JSON" : errorMessage(err));
      return;
    }
    setParseError(null);
    const id = shippedThemeId(parsed);
    save.mutate({ theme: id === "zeta" ? null : id ? { base: id } : parsed }, { onSuccess: () => setEditing(false) });
  };

  return (
    <Section title="Display">
      <Rows>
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
          stacked
          trailing={
            <div className="flex flex-col items-start gap-3">
              <ChipGroup
                aria-label="Theme"
                options={picked === "custom" ? [...shipped, { value: "custom", label: `${saved?.name ?? "Mine"} (custom)` }] : shipped}
                value={picked}
                onChange={pick}
                wrap
              />
              {!editing && (
                <Button
                  ref={customize}
                  size="sm"
                  disabled={!settings.data}
                  onClick={() => {
                    // Every value, to see what there is to change. Only the changed ones are saved.
                    const shown = resolveTheme(saved ?? {});
                    setText(JSON.stringify({ base: "zeta", ...saved, ...shown, name: picked === "custom" ? shown.name : "My theme" }, null, 2));
                    setParseError(null);
                    setEditing(true);
                  }}
                >
                  Customize
                </Button>
              )}
            </div>
          }
        />
        {editing && (
          <div className="flex flex-col gap-3 py-4">
            <p className="text-small text-muted">Paste or edit a theme. Colors only: anything that could load from the internet is dropped.</p>
            <Textarea
              aria-label="Theme JSON"
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
              rows={12}
              className="bg-bg font-mono text-small"
            />
            {parseError && <Banner tone="warn">{parseError}</Banner>}
            <div className="flex gap-2">
              <Button variant="primary" size="sm" disabled={save.isPending} onClick={applyTheme}>
                Apply theme
              </Button>
              <Button size="sm" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </Rows>
      <PartFailed title="Couldn't load this section" query={settings} />
      <ErrorBanner error={save.error} />
    </Section>
  );
}
