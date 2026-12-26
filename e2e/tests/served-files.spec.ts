/**
 * Files that mo serves as they are: next to a document (`/raw/<path>`) and by
 * their own address (`/raw`). They show in the browser, but their scripts never
 * run in mo's origin.
 */

import { mkdtempSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { test, expect, testdata, type MoServerHandle } from "./fixtures";

// A 2x3 PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==",
  "base64",
);

// Uses the API the way mo's own page does, and passes on the answer it got.
const SCRIPT = `
fetch("/_/api/groups").then((r) => fetch("/_/api/version?groups=" + r.status));
`;

let dir: string;

test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "mo-served-"));
  writeFileSync(join(dir, "script.js"), SCRIPT);
  writeFileSync(
    join(dir, "page.html"),
    `<!doctype html><h1>Plain page</h1><script src="script.js"></script><script src="raw/script.js"></script>`,
  );
  writeFileSync(
    join(dir, "figure.svg"),
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="40" height="30">` +
      `<text y="20">Figure</text><script xlink:href="script.js"/><script xlink:href="raw/script.js"/></svg>`,
  );
  writeFileSync(join(dir, "image.png"), PNG);
  copyFileSync(testdata("sample.pdf"), join(dir, "sample.pdf"));
  writeFileSync(join(dir, "notes.txt"), "plain notes\n");
  writeFileSync(
    join(dir, "doc.md"),
    `# Doc\n\n![png](image.png)\n\n![svg](figure.svg)\n\n[page](page.html)\n`,
  );
});

test.afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Opens `url` in a page that holds mo's cookie, and lists the API calls its scripts made. */
async function apiCallsFrom(page: Page, moServer: MoServerHandle, url: string) {
  await page.goto(moServer.baseURL);
  await expect(page.getByRole("heading", { name: "Initial" })).toBeVisible();
  const calls: string[] = [];
  await page.goto("about:blank");
  page.on("request", (r) => {
    if (r.resourceType() === "fetch") calls.push(r.url().replace(moServer.baseURL, ""));
  });
  const response = await page.goto(url);
  expect(response?.status()).toBe(200);
  // Scripts of a page that may run them have made their calls well before this.
  await page.waitForTimeout(1_000);
  return calls;
}

for (const name of ["page.html", "figure.svg"]) {
  test(`${name} next to a document shows, and its script does not run`, async ({
    moServer,
    page,
  }) => {
    const doc = await moServer.addFile(join(dir, "doc.md"));
    const url = `${moServer.baseURL}/_/api/groups/default/files/${doc.id}/raw/${name}`;
    expect(await apiCallsFrom(page, moServer, url)).toEqual([]);
    await expect(page.getByText(/Plain page|Figure/)).toBeVisible();
  });

  test(`${name} by its own address shows, and its script does not run`, async ({
    moServer,
    page,
  }) => {
    const file = await moServer.addFile(join(dir, name));
    // Its scripts sit at raw/script.js, which the server resolves next to the file.
    const url = `${moServer.baseURL}/_/api/groups/default/files/${file.id}/raw`;
    expect(await apiCallsFrom(page, moServer, url)).toEqual([]);
    await expect(page.getByText(/Plain page|Figure/)).toBeVisible();
  });
}

test("images in a document still show", async ({ moServer, page }) => {
  const doc = await moServer.addFile(join(dir, "doc.md"));
  await page.goto(`${moServer.baseURL}/?file=${doc.id}`);
  for (const alt of ["png", "svg"]) {
    await expect
      .poll(() =>
        page.getByAltText(alt, { exact: true }).evaluate((i: HTMLImageElement) => i.naturalWidth),
      )
      .toBeGreaterThan(0);
  }
});

test("an image opened as a file still shows", async ({ moServer, page }) => {
  const file = await moServer.addFile(join(dir, "image.png"));
  await page.goto(`${moServer.baseURL}/?file=${file.id}`);
  await expect
    .poll(() => page.locator("main img").evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBe(2);
});

test("plain text next to a document still shows", async ({ moServer, page }) => {
  const doc = await moServer.addFile(join(dir, "doc.md"));
  await page.goto(`${moServer.baseURL}/?file=${doc.id}`);
  await expect(page.getByRole("heading", { name: "Doc" })).toBeVisible();
  await page.goto(`${moServer.baseURL}/_/api/groups/default/files/${doc.id}/raw/notes.txt`);
  await expect(page.getByText("plain notes")).toBeVisible();
});
