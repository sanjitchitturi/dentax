import "./design.css";
import { createRoot } from "react-dom/client";
import { createElement } from "react";

const path = location.pathname.replace(/\/$/, "") || "/";
const publicAliases = new Map([
  ["/workflow", "/product"],
  ["/faq", "/help"],
  ["/license", "/about"],
]);

async function start() {
  const canonicalPath = publicAliases.get(path);
  if (canonicalPath) {
    location.replace(canonicalPath + location.search + location.hash);
    return;
  }
  const practiceRoute = path === "/app" || path.startsWith("/app/");
  const namedRoute =
    ["/login", "/signup", "/recover", "/demo"].includes(path) ||
    path.startsWith("/demo/");
  let deviceSession = false;
  if (practiceRoute && !localStorage.getItem("dentax-session")) {
    if (localStorage.getItem("dentax-device")) deviceSession = true;
    else {
      try {
        deviceSession = (await fetch("/api/session", { cache: "no-store" })).ok;
      } catch {}
    }
  }
  if (namedRoute || (practiceRoute && !deviceSession)) {
    const { setDecoder } = await import("@dentax/inventory/src/camera.js");
    setDecoder(() => import("./work/ean-decoder"));
    await import("@dentax/inventory/src/main.js");
    return;
  }
  if (practiceRoute || path === "/signin" || path === "/setup") {
    await import("./legacy");
    return;
  }
  const { Site } = await import("./release/Site");
  createRoot(document.getElementById("root")!).render(createElement(Site));
}
void start().catch(() => {
  const root = document.getElementById("root")!;
  const heading = document.createElement("h1");
  heading.textContent = "Dentax could not open this page.";
  const link = document.createElement("a");
  link.href = location.href;
  link.textContent = "Try again";
  root.replaceChildren(heading, link);
});
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/sw.js").catch(() => {});
}
