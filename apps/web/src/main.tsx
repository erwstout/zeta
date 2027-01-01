import "@zeta/ui/fonts.css";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { retryRefusedPictures } from "./lib/reconnect.ts";
import { createAppRouter, createQueryClient } from "./router.tsx";

retryRefusedPictures();
const queryClient = createQueryClient();
const router = createAppRouter();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App router={router} queryClient={queryClient} />
  </StrictMode>,
);
