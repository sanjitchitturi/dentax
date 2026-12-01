import { chromium, webkit, firefox, devices } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdir, mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import assert from "node:assert/strict";
await mkdir("test-results", { recursive: true });
const origin = new URL(
  process.env.DENTAX_TEST_ORIGIN || "http://localhost:5173",
).origin;
for (const [name, engine, options] of [
  ["desktop", chromium, { viewport: { width: 1440, height: 1000 } }],
  ["iphone", webkit, devices["iPhone 13"]],
  ["ipad", webkit, devices["iPad (gen 7)"]],
  ["android", chromium, devices["Pixel 7"]],
  ["firefox", firefox, { viewport: { width: 1280, height: 900 } }],
]) {
  const profile = await mkdtemp(
    join(
      process.platform === "darwin" ? "/private/tmp" : tmpdir(),
      "dentax-browser-",
    ),
  );
  const browserOptions = { ...options };
  if (engine === firefox && process.platform === "darwin") {
    const home = join(profile, "home");
    await mkdir(join(home, "Library/Application Support/Firefox/Profiles"), {
      recursive: true,
    });
    browserOptions.env = {
      ...process.env,
      HOME: home,
      CFFIXED_USER_HOME: home,
    };
  }
  const context = await engine.launchPersistentContext(
    join(profile, "profile"),
    browserOptions,
  );
  const page = await context.newPage();
  const failures = [];
  const toolbarErrors = [];
  page.on("pageerror", (error) => {
    if (
      error.stack?.includes(
        "https://vercel.live/_next-live/feedback/feedback.js",
      ) &&
      error.message.includes("due to access control checks")
    ) {
      toolbarErrors.push(error.message);
    } else {
      failures.push(error.message);
    }
  });
  for (const path of [
    "/",
    "/product",
    "/features",
    "/about",
    "/privacy",
    "/terms",
    "/pricing",
    "/help",
    "/security",
    "/accessibility",
    "/compare",
    "/changelog",
    "/demo",
    "/demo/use",
    "/demo/stock",
    "/demo/batches",
    "/demo/buying",
    "/demo/orders",
    "/demo/reports",
    "/demo/alerts",
    "/demo/suppliers",
    "/demo/activity",
    "/demo/counts",
    "/demo/settings",
    "/recover",
    "/signup",
    "/login",
  ]) {
    const response = await page.goto(origin + path, {
      waitUntil: "domcontentloaded",
    });
    assert.ok(
      response?.ok(),
      name + " " + path + " returned HTTP " + response?.status(),
    );
    try {
      await page.getByRole("heading", { level: 1 }).first().waitFor();
    } catch (cause) {
      throw new Error(
        name +
          " " +
          path +
          " did not render a heading. Title: " +
          (await page.title()) +
          ". App errors: " +
          JSON.stringify(failures),
        { cause },
      );
    }
    assert.equal(
      await page
        .getByRole("heading", { name: "Dentax could not open this page." })
        .count(),
      0,
      name + " " + path + " failed to initialise",
    );
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth + 2,
    );
    const a11y = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    const problems = a11y.violations.map((v) => ({
      id: v.id,
      targets: v.nodes.map((n) => n.target).slice(0, 3),
    }));
    console.log(JSON.stringify({ name, path, overflow, problems }));
    assert.ok(
      !overflow && !problems.length,
      name + " " + path + " failed layout or accessibility checks",
    );
    if (path === "/" || path === "/demo" || path === "/demo/use")
      await page.screenshot({
        path:
          "test-results/" +
          name +
          "-" +
          (path.replaceAll("/", "_") || "home") +
          ".png",
        fullPage: true,
      });
  }
  if (name === "iphone") {
    await page.goto(origin + "/");
    const menu = page.getByRole("button", { name: "Menu", exact: true });
    await menu.click();
    await page.getByRole("link", { name: "Features", exact: true }).waitFor();
    assert.equal(await menu.getAttribute("aria-expanded"), "true");
    await menu.press("Escape");
    assert.equal(await menu.getAttribute("aria-expanded"), "false");
    await page.getByRole("button", { name: "Stock", exact: true }).click();
    await page.getByRole("link", { name: "Open stock by location" }).waitFor();
    await page.getByRole("link", { name: "Sign in", exact: true }).click();
    await page
      .getByLabel("Password", { exact: true })
      .fill("local-browser-check");
    await page.getByRole("button", { name: "Show password" }).click();
    assert.equal(
      await page.locator("#auth-password").getAttribute("type"),
      "text",
    );
    await page.getByRole("button", { name: "Hide password" }).click();
    await page.getByRole("link", { name: "Forgot your password?" }).click();
    await page.getByRole("heading", { name: "Recover access" }).waitFor();
    await page.goto(origin + "/demo");
    await page.getByText("More actions", { exact: true }).click();
    await page
      .getByRole("button", { name: "Receive stock", exact: true })
      .waitFor();
    await page.getByRole("button", { name: "Workspace menu" }).click();
    await page
      .getByRole("navigation", { name: "Workspace" })
      .getByRole("button", { name: "Stock", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "Materials", exact: true })
      .waitFor();
  }
  if (name === "desktop") {
    await page.goto(origin + "/");
    await page.getByRole("heading", { level: 1 }).first().waitFor();
    assert.equal(await page.title(), "Dentax");
    const navigation = page.getByRole("navigation", {
      name: "Main navigation",
    });
    await navigation.getByRole("link", { name: "Compare" }).click();
    await page.waitForURL(origin + "/compare");
    await navigation
      .locator('a[aria-current="page"]')
      .filter({ hasText: "Compare" })
      .waitFor();
    await page.waitForFunction(() => document.title === "Compare | Dentax");
    assert.equal(
      await page.getByRole("navigation", { name: "On this page" }).count(),
      0,
    );
    assert.equal(
      await page.locator(".wordmark img").first().getAttribute("src"),
      "/dentax-192.png",
    );
    assert.equal(
      await page.getByRole("link", { name: "Licence", exact: true }).count(),
      0,
    );
    for (const [oldPath, newPath] of [
      ["/workflow", "/product"],
      ["/license", "/about"],
      ["/faq", "/help"],
    ]) {
      await page.goto(origin + oldPath + "?from=bookmark");
      await page.waitForURL(origin + newPath + "?from=bookmark");
    }
    await page.route("**/api/plan", (route) =>
      route.fulfill({ json: { available: false } }),
    );
    await page.goto(origin + "/signup");
    await page
      .getByRole("status")
      .filter({ hasText: "Public registration is closed" })
      .waitFor();
    assert.equal(await page.locator("input[name=email]").count(), 0);
    await page.unroute("**/api/plan");
    await page.goto(origin + "/login");
    const password = page.getByLabel("Password", { exact: true });
    await password.waitFor();
    assert.equal(await password.count(), 1);
    const visibility = page
      .locator(".password-control")
      .getByRole("button", { name: "Show password" });
    await visibility.waitFor();
    assert.equal(await visibility.textContent(), "");
    await page.getByRole("link", { name: "KSD", exact: true }).click();
    await page.getByRole("heading", { name: "King’s Street Dental" }).waitFor();
    const robots = page.locator('meta[name="robots"]');
    await robots.waitFor({ state: "attached" });
    assert.equal(await robots.getAttribute("content"), "noindex, nofollow");
    const practiceCalls = [];
    const onRequest = (request) => {
      if (new URL(request.url()).pathname === "/api/practice")
        practiceCalls.push(request.method());
    };
    page.on("request", onRequest);
    await page.getByRole("link", { name: "Open KSD sample practice" }).click();
    await page.getByText("Dr. Kalyan", { exact: true }).waitFor();
    await page
      .getByRole("button", { name: "Materials baseline", exact: true })
      .click();
    await page.waitForURL("**/demo/ksd/reports?report=materials-baseline");
    await page.reload();
    await page.getByRole("heading", { name: "Baseline evidence" }).waitFor();
    assert.equal(await page.locator("#from").inputValue(), "2027-01-01");
    assert.equal(await page.locator("#to").inputValue(), "2027-01-31");
    await page.goBack();
    await page
      .getByRole("heading", { name: "Practice overview", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "Review transfer", exact: true })
      .first()
      .click();
    const sampleTransfer = page.getByRole("dialog");
    await sampleTransfer
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await sampleTransfer.waitFor({ state: "hidden" });
    await page
      .getByRole("button", { name: "Review transfer", exact: true })
      .first()
      .click();
    await sampleTransfer
      .locator("input[name=reason]")
      .fill("KSD sample transfer");
    await sampleTransfer.locator("footer button.primary").click();
    await page.getByRole("status").filter({ hasText: "saved" }).waitFor();
    await page
      .getByRole("navigation", { name: "Workspace" })
      .getByRole("button", { name: "Stock", exact: true })
      .click();
    await page.waitForURL(origin + "/demo/ksd/stock");
    assert.equal(
      await page.evaluate(
        () => JSON.parse(localStorage.getItem("dentax-ksd-preview-v1")).name,
      ),
      "King’s Street Dental",
    );
    assert.equal(
      await page.evaluate(() => localStorage.getItem("dentax-v2-example")),
      null,
    );
    assert.deepEqual(practiceCalls, []);
    page.off("request", onRequest);
    await page.goto(origin + "/demo");
    await page
      .getByRole("button", { name: "Review transfer", exact: true })
      .first()
      .click();
    const transfer = page.locator("dialog[open]");
    assert.equal(
      await transfer.locator("select[name=destination]").inputValue(),
      "Surgery 1",
    );
    assert.equal(await transfer.locator("input[name=qty]").inputValue(), "1");
    assert.equal(await transfer.locator("select[name=lot]").inputValue(), "l0");
    await transfer
      .locator("input[name=reason]")
      .fill("Restock the treatment room");
    await transfer.locator("footer button.primary").click();
    await page.getByRole("status").filter({ hasText: "saved" }).waitFor();
    await page
      .getByRole("button", { name: "Track delivery", exact: true })
      .click();
    await page.getByRole("heading", { name: "PO-0003", exact: true }).waitFor();
    await page.goto(origin + "/demo/use");
    await page.locator("button[data-form=Usage]").first().click();
    const dialog = page.locator("dialog[open]");
    await dialog
      .getByRole("combobox", { name: "Source location" })
      .selectOption("Main stockroom");
    await dialog
      .getByRole("spinbutton", { name: "Quantity used", exact: true })
      .fill("0.2");
    await dialog
      .getByRole("button", { name: "Record use", exact: true })
      .click();
    await page.getByRole("status").filter({ hasText: "saved" }).waitFor();
    await page.goto(origin + "/demo/reports");
    for (const reportName of [
      "Spending by supplier",
      "Product usage",
      "Surgery usage",
      "Wastage summary",
      "Purchase expenditure",
      "Cost per treatment category",
    ]) {
      await page.locator("#reportType").selectOption(reportName);
      await page
        .getByRole("heading", { name: reportName, exact: true })
        .waitFor();
    }
    await page.locator("#reportType").selectOption("Stock valuation");
    for (const type of ["csv", "xlsx", "pdf"]) {
      const pending = page.waitForEvent("download");
      await page.locator(`button[data-export="${type}"]`).click();
      const download = await pending;
      const bytes = await readFile(await download.path());
      assert.ok(download.suggestedFilename().endsWith("." + type));
      if (type === "xlsx") {
        const sheet = unzipSync(bytes)["xl/worksheets/sheet1.xml"];
        assert.match(strFromU8(sheet), /<row/);
      } else if (type === "pdf") {
        assert.match(bytes.toString("latin1"), /^%PDF-[\s\S]+%%EOF/);
      } else {
        assert.ok(bytes.toString("utf8").trim().split(/\r?\n/).length > 1);
      }
    }
    console.log("PASS sample chairside entry and CSV, Excel and PDF downloads");
  }
  console.log(
    JSON.stringify({
      name,
      errors: failures,
      previewToolbarErrors: toolbarErrors.length,
    }),
  );
  await context.close();
  const downloads = join(profile, "home", "Downloads");
  if (
    engine === firefox &&
    process.platform === "darwin" &&
    existsSync(downloads)
  ) {
    // Finder adds a deny-delete ACL to Downloads when Firefox creates its temporary home.
    execFileSync("/bin/chmod", ["-N", downloads]);
  }
  await rm(profile, { recursive: true, force: true });
  assert.deepEqual(failures, []);
}
