import type { Preview } from "@storybook/react-vite";
import "../src/styles/fonts.css";
import "../src/styles/index.css";
import { ThemeProvider } from "../src/theme/ThemeProvider";
import { ToastProvider } from "../src/components/molecules/Toast";

const preview: Preview = {
  parameters: {
    layout: "fullscreen",
    backgrounds: { disable: true },
    controls: { expanded: true },
    options: { storySort: { order: ["Tokens", "Atoms", "Molecules", "Organisms"] } },
  },
  decorators: [
    (Story) => (
      <ThemeProvider className="min-h-dvh p-5">
        <ToastProvider>
          <Story />
        </ToastProvider>
      </ThemeProvider>
    ),
  ],
};
export default preview;
