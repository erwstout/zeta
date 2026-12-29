import type { Preview } from "@storybook/react-vite";
import "../src/styles/fonts.css";
import "../src/styles/index.css";
import { ThemeProvider } from "../src/theme/ThemeProvider";
import { type ThemeId, themes } from "../src/theme/tokens";
import { ToastProvider } from "../src/components/molecules/Toast";

const preview: Preview = {
  globalTypes: {
    theme: {
      toolbar: { title: "Theme", icon: "paintbrush", items: Object.entries(themes).map(([value, t]) => ({ value, title: t.name })), dynamicTitle: true },
    },
  },
  initialGlobals: { theme: "zeta" satisfies ThemeId },
  parameters: {
    layout: "fullscreen",
    backgrounds: { disable: true },
    controls: { expanded: true },
    options: { storySort: { order: ["Tokens", "Atoms", "Molecules", "Organisms"] } },
  },
  decorators: [
    (Story, { globals }) => (
      // Keyed, not controlled: the user theme story sets its own.
      <ThemeProvider key={globals.theme} defaultTheme={{ base: globals.theme }} className="min-h-dvh p-5">
        <ToastProvider>
          <Story />
        </ToastProvider>
      </ThemeProvider>
    ),
  ],
};
export default preview;
