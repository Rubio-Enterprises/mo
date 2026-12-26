/**
 * What this fork does differently from upstream, tested on the started program.
 * FORK.md names these tests: a sync with upstream must keep them passing.
 *
 * The server runs in the background here, as a user starts it, so that the flags
 * also have to survive the step from the command to the process it spawns.
 */

import { spawn, spawnSync } from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, expect, type Locator, type Page } from "@playwright/test";

const MO_BIN = resolve(dirname(fileURLToPath(import.meta.url)), "../../mo");

async function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const srv = createServer();
    srv.on("error", rej);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address() as { port: number };
      srv.close(() => res(port));
    });
  });
}

class Mo {
  readonly dir = mkdtempSync(join(tmpdir(), "mo-fork-"));
  readonly env = { ...process.env, XDG_STATE_HOME: join(this.dir, "state") };
  constructor(readonly port: number) {}

  get url() {
    return `http://localhost:${this.port}`;
  }

  write(name: string, text: string): string {
    const path = join(this.dir, name);
    writeFileSync(path, text);
    return path;
  }

  run(...args: string[]) {
    return spawnSync(MO_BIN, ["-p", String(this.port), ...args], {
      env: this.env,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  }

  /** Runs `mo` and returns the ID of each file it opened, by name. */
  open(...args: string[]): Record<string, string> {
    const r = this.run("--no-open", "--json", ...args);
    expect(r.status, r.stderr).toBe(0);
    const { files } = JSON.parse(r.stdout) as { files: { name: string; url: string }[] };
    return Object.fromEntries(
      files.map((f) => [f.name, new URL(f.url).searchParams.get("file") ?? ""]),
    );
  }

  token(): string {
    return readFileSync(
      join(this.env.XDG_STATE_HOME, "mo/token", `mo-${this.port}.token`),
      "utf-8",
    ).trim();
  }

  /** The status mo answers with, for a request that names `host`. */
  async status(
    host: string,
    path = "/",
    headers: Record<string, string> = {},
    method = "GET",
  ): Promise<number> {
    return new Promise((res, rej) => {
      httpRequest(
        { host: "127.0.0.1", port: this.port, path, method, headers: { ...headers, Host: host } },
        (r) => {
          r.resume();
          res(r.statusCode ?? 0);
        },
      )
        .on("error", rej)
        .end();
    });
  }

  pids(): number[] {
    const r = this.run("--status", "--json");
    return (JSON.parse(r.stdout) as { pid?: number }[]).flatMap((s) => s.pid ?? []);
  }
}

const test = base.extend<{ mo: Mo }>({
  mo: async ({}, use) => {
    const mo = new Mo(await freePort());
    await use(mo);
    mo.run("--shutdown");
    rmSync(mo.dir, { recursive: true, force: true });
  },
});

const filler = (word: string) => Array.from({ length: 40 }, (_, i) => `${word} ${i}.\n\n`).join("");

/** The part of the page that scrolls. */
const pane = (page: Page) => page.locator("main > .overflow-y-auto");

const scrollTop = (page: Page) => pane(page).evaluate((p) => p.scrollTop);

/** How far `target` is below the top of the part that scrolls. */
const offset = (target: Locator) =>
  target.evaluate(
    (el) =>
      el.getBoundingClientRect().top -
      el.closest("main > .overflow-y-auto")!.getBoundingClientRect().top,
  );

test.describe("ticks", () => {
  const doc = "# Tasks\n\n- [ ] buy milk\n- [x] call home\n- [ ] water plants\n";
  const box = (page: Page, text: string) =>
    page.locator("li.task-list-item", { hasText: text }).getByRole("checkbox");

  test("a tick shows in every browser, survives a restart and leaves the file alone", async ({
    mo,
    page,
    browser,
  }) => {
    const path = mo.write("tasks.md", doc);
    const id = mo.open(path)["tasks.md"];
    await page.goto(`${mo.url}/?file=${id}`);
    const other = await (await browser.newContext()).newPage();
    await other.goto(`${mo.url}/?file=${id}`);
    await expect(box(other, "buy milk")).not.toBeChecked();

    await box(page, "buy milk").click();
    await box(page, "call home").click();
    await expect(box(page, "buy milk")).toBeChecked();
    await expect(box(other, "buy milk")).toBeChecked();
    await expect(box(other, "call home")).not.toBeChecked();
    expect(readFileSync(path, "utf-8")).toBe(doc);

    // A stop and a new start read the saved session; a restart hands it over.
    expect(mo.run("--shutdown").status).toBe(0);
    mo.open();
    await page.goto(`${mo.url}/?file=${id}`);
    await expect(box(page, "buy milk")).toBeChecked();
    await expect(box(page, "call home")).not.toBeChecked();
    await expect(box(page, "water plants")).not.toBeChecked();

    const [before] = mo.pids();
    expect(mo.run("--restart").status).toBe(0);
    await expect.poll(() => mo.pids().filter((p) => p !== before).length).toBe(1);
    await page.goto(`${mo.url}/?file=${id}`);
    await expect(box(page, "buy milk")).toBeChecked();
    await expect(box(page, "call home")).not.toBeChecked();
    await other.context().close();
  });
});

test.describe("moving between files", () => {
  test.beforeEach(({ mo }) => {
    mo.write(
      "one.md",
      `# One\n\n${filler("Above")}## Middle\n\n[to the details](two.md#details) and [to two](two.md)\n\n${filler("Below")}`,
    );
    mo.write("two.md", `# Two\n\n${filler("Before")}## Details\n\n${filler("After")}`);
  });

  test("back and forward return to the same place", async ({ mo, page }) => {
    const id = mo.open(join(mo.dir, "one.md"))["one.md"];
    await page.goto(`${mo.url}/?file=${id}`);
    const middle = page.getByRole("heading", { name: "Middle" });
    await middle.evaluate((h) => h.scrollIntoView());
    await pane(page).evaluate((p) => p.scrollBy(0, -120));
    // The page notes the heading it is at a moment after it moved.
    await page.waitForTimeout(300);
    const left = await offset(middle);
    expect(left).toBeGreaterThan(50);

    await page.getByRole("link", { name: "to two" }).click();
    await expect(page.getByRole("heading", { name: "Two" })).toBeVisible();
    await expect.poll(() => scrollTop(page)).toBe(0);
    await pane(page).evaluate((p) => p.scrollTo(0, 400));
    await page.waitForTimeout(300);

    await page.getByRole("button", { name: "Go back" }).click();
    await expect(middle).toBeVisible();
    await expect.poll(() => offset(middle).then((o) => Math.abs(o - left))).toBeLessThan(3);

    await page.getByRole("button", { name: "Go forward" }).click();
    await expect(page.getByRole("heading", { name: "Two" })).toBeAttached();
    await expect.poll(() => scrollTop(page).then((s) => Math.abs(s - 400))).toBeLessThan(3);
    await expect(page.getByRole("button", { name: "Go forward" })).toBeDisabled();
  });

  test("a link to a heading in another file opens at that heading", async ({ mo, page, context }) => {
    const id = mo.open(join(mo.dir, "one.md"))["one.md"];
    await page.goto(`${mo.url}/?file=${id}`);
    const link = page.getByRole("link", { name: "to the details" });
    const href = await link.getAttribute("href");
    await link.click();
    const details = page.getByRole("heading", { name: "Details" });
    await expect.poll(() => offset(details).then(Math.abs)).toBeLessThan(60);
    expect(new URL(page.url()).hash).toBe("#details");

    // The same link in a new tab, where the server first has to find the file.
    // It must be a new one: this tab would return to the place it was at.
    const tab = await context.newPage();
    await tab.goto(mo.url + href);
    const there = tab.getByRole("heading", { name: "Details" });
    await expect.poll(() => offset(there).then(Math.abs)).toBeLessThan(60);
    expect(new URL(tab.url()).hash).toBe("#details");
  });

  test("the page keeps its place when the file is saved", async ({ mo, page }) => {
    const path = join(mo.dir, "one.md");
    const id = mo.open(path)["one.md"];
    await page.goto(`${mo.url}/?file=${id}`);
    const middle = page.getByRole("heading", { name: "Middle" });
    await middle.evaluate((h) => h.scrollIntoView());
    const before = await offset(middle);
    const loading: boolean[] = [];
    await page.exposeFunction("sawLoading", () => loading.push(true));
    await page.evaluate(() => {
      const main = document.querySelector("main")!;
      new MutationObserver(() => {
        if (main.textContent?.includes("Loading...")) {
          (window as unknown as { sawLoading(): void }).sawLoading();
        }
      }).observe(main, { childList: true, subtree: true });
    });

    appendFileSync(path, "\nA new last line.\n");
    await expect(page.getByText("A new last line.")).toBeAttached();
    await page.waitForTimeout(300);
    expect(Math.abs((await offset(middle)) - before)).toBeLessThan(3);
    expect(loading).toEqual([]);
    await expect(page.getByRole("button", { name: /raw/i })).toBeInViewport();
  });
});

test.describe("who may use the server", () => {
  test("a request needs the secret, and a name that is known", async ({ mo }) => {
    mo.open(mo.write("a.md", "# A\n"));
    const own = `localhost:${mo.port}`;
    expect(await mo.status(own, "/_/api/groups")).toBe(401);
    expect(await mo.status(own, "/_/api/groups", { "X-Mo-Token": "wrong" })).toBe(401);
    expect(await mo.status(own, "/_/api/groups", { "X-Mo-Token": mo.token() })).toBe(200);
    for (const host of ["other.example", `other.example:${mo.port}`]) {
      expect(await mo.status(host)).toBe(403);
      expect(await mo.status(host, "/_/api/groups", { "X-Mo-Token": mo.token() })).toBe(403);
    }
  });

  test("another site cannot change anything, even with the secret", async ({ mo }) => {
    const id = mo.open(mo.write("a.md", "# A\n"))["a.md"];
    const own = `localhost:${mo.port}`;
    const file = `/_/api/groups/default/files/${id}`;
    const secret = { "X-Mo-Token": mo.token() };
    const foreign = [{ "Sec-Fetch-Site": "cross-site" }, { Origin: "https://other.example" }];
    for (const from of foreign) {
      expect(await mo.status(own, file, { ...secret, ...from }, "DELETE")).toBe(403);
    }
    expect(await mo.status(own, `${file}/content`, secret)).toBe(200);
    const page = { "Sec-Fetch-Site": "same-origin", Origin: `http://${own}` };
    expect(await mo.status(own, file, { ...secret, ...page }, "DELETE")).toBeLessThan(300);
    expect(await mo.status(own, `${file}/content`, secret)).toBe(404);
  });

  test("--trusted-host lets the named proxy through, and no one else", async ({ mo }) => {
    mo.open("--trusted-host", "docs.example", "--trusted-host", "docs.example:8443", mo.write("a.md", "# A\n"));
    const check = async () => {
      const secret = { "X-Mo-Token": mo.token() };
      for (const host of ["docs.example", "docs.example:8443", `localhost:${mo.port}`]) {
        expect(await mo.status(host), host).toBe(200);
        expect(await mo.status(host, "/_/api/groups", secret), host).toBe(200);
        expect(await mo.status(host, "/_/api/groups"), host).toBe(401);
      }
      for (const host of ["other.example", "docs.example:9999", "sub.docs.example"]) {
        expect(await mo.status(host), host).toBe(403);
        expect(await mo.status(host, "/_/api/groups", secret), host).toBe(403);
      }
    };
    await check();

    const [before] = mo.pids();
    expect(mo.run("--restart").status).toBe(0);
    await expect.poll(() => mo.pids().filter((p) => p !== before).length).toBe(1);
    await check();
  });

  test("a page opened under a trusted name works in full", async ({ mo, page }) => {
    // Chromium sends every *.localhost name to this machine and treats it as secure.
    const host = `docs.localhost:${mo.port}`;
    const path = mo.write("a.md", "# A\n\n- [ ] one\n");
    const id = mo.open("--trusted-host", host, path)["a.md"];
    await page.goto(`http://${host}/?file=${id}`);
    await page.getByRole("checkbox").click();
    await expect(page.getByRole("checkbox")).toBeChecked();
    await page.reload();
    await expect(page.getByRole("checkbox")).toBeChecked();
    appendFileSync(path, "\nSaved again.\n");
    await expect(page.getByText("Saved again.")).toBeVisible();

    const response = await page.goto(`http://other.localhost:${mo.port}/`);
    expect(response?.status()).toBe(403);
  });
});

test("a watched folder skips what Git ignores, and --no-ignore outlives a restart", async ({ mo }) => {
  mkdirSync(join(mo.dir, ".git"));
  mo.write(".gitignore", "drafts.md\n");
  mo.write("notes.md", "# Notes\n");
  mo.write("drafts.md", "# Drafts\n");
  const names = async () => {
    const r = await fetch(`${mo.url}/_/api/groups`, { headers: { "X-Mo-Token": mo.token() } });
    const groups = (await r.json()) as { name: string; files: { name: string }[] }[];
    return Object.fromEntries(groups.map((g) => [g.name, g.files.map((f) => f.name).sort()]));
  };
  mo.open("-w", mo.dir);
  mo.open("-w", "--no-ignore", "-t", "all", mo.dir);
  expect(await names()).toEqual({ default: ["notes.md"], all: ["drafts.md", "notes.md"] });

  // A new file goes to the groups that want it, also after the session came back.
  const [before] = mo.pids();
  expect(mo.run("--restart").status).toBe(0);
  await expect.poll(() => mo.pids().filter((p) => p !== before).length).toBe(1);
  appendFileSync(join(mo.dir, ".gitignore"), "later.md\n");
  mo.run("--shutdown");
  await expect.poll(() => mo.pids().length).toBe(0);
  mo.open(mo.write("named.md", "# Named\n"));
  mo.write("later.md", "# Later\n");
  const all = ["drafts.md", "later.md", "named.md", "notes.md"];
  await expect.poll(names).toEqual({ default: ["named.md", "notes.md"], all });
});

test("two starts at once leave one server, with the files of both", async ({ mo }) => {
  // More than two, because two starts do not always meet.
  const names = Array.from({ length: 8 }, (_, i) => `${i}.md`);
  const start = (name: string) =>
    new Promise<number | null>((res) => {
      spawn(MO_BIN, ["-p", String(mo.port), "--no-open", mo.write(name, `# ${name}\n`)], {
        env: mo.env,
        stdio: "ignore",
      }).on("exit", res);
    });
  expect(await Promise.all(names.map(start))).toEqual(names.map(() => 0));

  // One secret, and it is the one of the server that answers.
  const res = await fetch(`${mo.url}/_/api/groups`, { headers: { "X-Mo-Token": mo.token() } });
  expect(res.status).toBe(200);
  const groups = (await res.json()) as { files: { name: string }[] }[];
  expect(groups.flatMap((g) => g.files.map((f) => f.name)).sort()).toEqual(names);

  const left = spawnSync("sh", ["-c", `ps -eo args | grep -c "[m]o --port ${mo.port} "`], {
    encoding: "utf-8",
  });
  expect(left.stdout.trim()).toBe("1");
});

test("a start that loses the port leaves the secret of the running server alone", async ({ mo }) => {
  mo.open(mo.write("a.md", "# A\n"));
  const secret = mo.token();
  const saved = mo.write("saved.json", JSON.stringify({ groups: { default: [join(mo.dir, "a.md")] } }));
  // The process a start leaves behind is called like this. It does not look for a server first.
  const loser = mo.run("--foreground", "--no-open", "--restore", saved);
  expect(loser.status).not.toBe(0);
  expect(mo.token()).toBe(secret);
  expect(await mo.status(`localhost:${mo.port}`, "/_/api/groups", { "X-Mo-Token": secret })).toBe(200);
});

test("--status finds a server that runs with --foreground, without its port", async ({ mo }) => {
  const server = spawn(
    MO_BIN,
    ["-p", String(mo.port), "--no-open", "--foreground", mo.write("a.md", "# A\n")],
    { env: mo.env, stdio: "ignore" },
  );
  try {
    const status = () =>
      spawnSync(MO_BIN, ["--status"], { env: mo.env, encoding: "utf-8" }).stdout;
    await expect.poll(status).toContain(`http://localhost:${mo.port} (pid ${server.pid}`);
  } finally {
    server.kill();
  }
});
