import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button } from "../components/atoms/Button";
import { StatusPill } from "../components/atoms/StatusPill";
import { TextInput } from "../components/atoms/TextInput";
import { Wordmark } from "../components/atoms/Wordmark";
import { useTheme } from "../theme/ThemeProvider";
import { colorTokens, cssVar, gameStatuses, parseTheme } from "../theme/tokens";

const meta: Meta = { title: "Tokens" };
export default meta;

const Swatch = ({ name, v }: { name: string; v: string }) => (
  <div className="flex items-center gap-3">
    <span className="size-10 rounded-md border border-line" style={{ background: `var(${v})` }} />
    <div>
      <div className="font-semibold">{name}</div>
      <code className="text-small text-muted">{v}</code>
    </div>
  </div>
);

export const Palette: StoryObj = {
  render: () => (
    <div className="flex max-w-4xl flex-col gap-8">
      <Wordmark size={40} />
      <section className="grid grid-cols-3 gap-4">
        {colorTokens.map((t) => (
          <Swatch key={t} name={`color.${t}`} v={cssVar("color", t)} />
        ))}
      </section>
      <section className="flex flex-wrap gap-2">
        {gameStatuses.map((s) => (
          <StatusPill key={s} status={s} />
        ))}
      </section>
      <section className="flex flex-col gap-2">
        <div className="font-display text-display-xl font-extrabold">Display XL 46</div>
        <div className="font-display text-display-l font-extrabold">Display L 36</div>
        <div className="font-display text-number font-extrabold">28 · Number</div>
        <div className="font-display text-heading font-extrabold">Heading 22</div>
        <div className="text-body">Body 15 — Inter</div>
        <div className="text-body font-semibold">Body strong 15/600</div>
        <div className="text-small text-muted">Small 13</div>
        <div className="text-label font-bold uppercase text-muted">Label 12 caps</div>
      </section>
      <section className="flex flex-wrap items-end gap-4">
        {["sm", "md", "lg", "xl", "2xl", "full"].map((r) => (
          <div key={r} className="text-center text-small text-muted">
            <div className={`mb-1 size-16 bg-raised rounded-${r}`} />
            {r}
          </div>
        ))}
      </section>
    </div>
  ),
};

const example = `{
  "name": "Ocean",
  "color": { "accent": "#5CE1E6", "bg": "#0A1418", "surface": "#11222A", "raised": "#18303A" }
}`;

/** Users theme ZETA with a small JSON of token values. Only colors, status and scrim are themeable. */
export const UserTheme: StoryObj = {
  render: function Render() {
    const { setTheme, theme } = useTheme();
    const [json, setJson] = useState(example);
    const [err, setErr] = useState("");
    return (
      <div className="flex max-w-xl flex-col gap-4">
        <div className="text-label font-bold uppercase text-muted">Current: {theme.name}</div>
        <textarea
          aria-label="Theme JSON"
          value={json}
          onChange={(e) => setJson(e.target.value)}
          rows={8}
          className="rounded-lg border border-line bg-raised p-3 font-mono text-small"
        />
        {err && <div className="text-status-dropped">{err}</div>}
        <div className="flex gap-2">
          <Button
            variant="primary"
            onClick={() => {
              try {
                setTheme(parseTheme(json));
                setErr("");
              } catch (e) {
                setErr(String(e));
              }
            }}
          >
            Apply theme
          </Button>
          <Button onClick={() => setTheme({})}>Reset to default</Button>
        </div>
        <TextInput placeholder="Preview field" />
        <div className="flex gap-2">
          {gameStatuses.map((s) => (
            <StatusPill key={s} status={s} />
          ))}
        </div>
      </div>
    );
  },
};
