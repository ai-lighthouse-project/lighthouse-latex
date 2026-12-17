// What the LaTeX editor's browser tests share: a project to open -- a git repository the test makes, with a script that
// draws an SVG -- a file opened as an agent's link to it opens it (`ag://latex/file/<path>`, drawn as Chat draws a
// message and clicked), the app's pane and panel, one started as the reader starts an app -- the list's App Dock, "New
// app" -- on a folder with its agent (and closed again), and what a preview's PDF viewer says. The calls its panel makes over its own connection to Lighthouse are held or
// changed with Lighthouse's `holdCalls` (./lighthouse/test).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { APIRequestContext, FrameLocator, Page } from "@playwright/test";
import { atEnd, closePanel, expect } from "./lighthouse/test";
import { GATHERER } from "./lighthouse/home";
import { CLAUDE, openActor } from "./lighthouse/home";
import { openAppsMenu, sidebar, sidebarMenu, sidebarPopupPage } from "./lighthouse/sidebar";

export const editorPane = (page: Page) => page.locator("#top-row > .app-pane[data-app=latex]");
export const editorPanel = (page: Page) => editorPane(page).frameLocator("iframe");

export function project(): { repo: string; plot: string } {
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lighthouse-latex-")));
  const plot = path.join(repo, "plot.py");
  fs.writeFileSync(
    plot,
    'print(\'drawing\')\nopen(\'out.svg\', \'w\').write(\'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#3a7"/></svg>\')\n',
  );
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@t",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@t",
  };
  execFileSync("git", ["init", "-q"], { cwd: repo, env });
  execFileSync("git", ["add", "."], { cwd: repo, env });
  execFileSync("git", ["commit", "-qm", "init"], { cwd: repo, env });
  return { repo, plot };
}

/** For expect.poll: what pdf.js's viewer in a preview says of its PDF -- `expr`, of its PDFViewerApplication `app` -- or
 * null while there is no viewer, or none with its PDF loaded yet. A viewer's frame is there before pdf.js has run in it
 * (no PDFViewerApplication yet), and expect.poll does not call again after a call that throws. */
export const inPdf = (page: Page, expr: string) => async () => {
  const viewer = page.frames().find((f) => /\/api\/fileedit\/pdfjs\/web\/viewer\.html/.test(f.url()));
  if (!viewer) return null;
  return viewer
    .evaluate(`(app => (app && app.pdfDocument ? ${expr} : null))(globalThis.PDFViewerApplication)`)
    .catch((e: Error) => `not read: ${e.message}`); // its frame gone meanwhile (a PDF built again): read again
};

/** A message's words in the actor's pane, drawn as Chat draws them (the page's markdown): its first link. */
async function says(page: Page, id: string, md: string) {
  await page.locator("#pane-here").evaluate(
    (here, [id, text]) => {
      const ag = (window as unknown as { agPage: { ui: { markdown: (t: string) => HTMLElement } } }).agPage;
      const box = ag.ui.markdown(text);
      box.id = id;
      Object.assign(box.style, { position: "absolute", left: "40px", top: "60px", zIndex: "50" });
      here.append(box);
    },
    [id, md],
  );
  return page.locator(`#${id} a`).first();
}

let links = 0;
/** What an agent's link to a file names, as Lighthouse's links say it must (they open only the instance they
 * name, or a new one on the machine they name; one naming neither opens nothing): the LaTeX editor open in the test
 * home's gatherer, else a new one here. */
async function linkTarget(page: Page): Promise<string> {
  const got = await page.request.get(`/api/apps?gatherer=${encodeURIComponent(GATHERER)}`);
  const listed = (await got.json()) as { instances?: { id: string; app: string }[] };
  const open = listed.instances?.find((i) => i.app === "latex");
  return open ? `?instance=${open.id}` : "?new=1&machine=local";
}
const folderOf = new WeakMap<Page, string>(); // the folder a LaTeX editor the page opens with none named is opened on
/** The file opened in a LaTeX editor as an agent's link to it opens it: the one open takes it, else a new one -- on the
 * file's folder: the test home's actors work in a folder that is not there (a link of theirs names none), so the
 * page's open of one is given the file's. */
export async function openFile(page: Page, file: string) {
  if (!folderOf.has(page)) await opensAt(page, () => folderOf.get(page));
  folderOf.set(page, path.dirname(file));
  const n = ++links;
  const target = await linkTarget(page);
  const link = await says(page, `said-${n}`, `[${path.basename(file)}](ag://latex/file${file}${target})`);
  await link.click();
  await expect(editorPane(page)).toHaveCount(1);
  await expect(editorPanel(page).locator(".ed-head .ed-path")).toContainText(path.basename(file));
  await expect(editorPanel(page).locator(".cm-content")).toHaveCount(1);
  await page.locator(`#said-${n}`).evaluate((el) => el.remove());
}

/** The page's opens of a LaTeX editor that name no folder given `folder()`'s: on the page's own connection (the system
 * tier's apps.open: Lighthouse's shipped opensAs) -- or, a Lighthouse from before it ships one (lighthouse/connection.ts), its
 * POST /api/apps/open. */
async function opensAt(page: Page, folder: () => string | undefined) {
  const connection = await import("./lighthouse/connection").catch(() => null);
  if (connection)
    return connection.opensAs(page, (args, go) => {
      if (args.app !== "latex" || args.folder) return false;
      go.pass({ ...args, folder: folder() });
      return true;
    });
  await page.route("**/api/apps/open", async (route) => {
    const b = route.request().postDataJSON() as { folder?: string | null };
    await route.continue({ postData: JSON.stringify({ ...b, folder: b.folder || folder() }) });
  });
}

/** Claude Code set up here, and only it -- whatever the machine has (CI: none) -- so what starts an actor is offered:
 * in the home the page follows, held still from its first. Before the page opens. */
export async function claudeRuns(page: Page) {
  const runs = (home: { harnesses: string[]; harness_info: Record<string, object> }) => {
    home.harnesses = ["claude"];
    home.harness_info.claude = { ...home.harness_info.claude, runs: true };
    return home;
  };
  await homeAs(page, runs);
  // and the list's (the Sidebar's), which follows the home on its own connection -- a Lighthouse from before it ships no
  // such helper (lighthouse/sidebar.ts), and its list reads the page's home
  const sidebar = await import("./lighthouse/sidebar").catch(() => null);
  if (sidebar) await sidebar.sidebarHomeAs(page, runs);
}

/** A home as a test changes it: JSON, read as it comes. */
type Home = ReturnType<typeof JSON.parse>;
/** The home the page follows as `change` makes it, held still from its first, as a load reads it: on the page's own
 * connection (the system tier's home.watch: Lighthouse's shipped pageHomeAs) -- or, a Lighthouse from before it ships one
 * (lighthouse/connection.ts), its GET /api/home, its streams held back. */
async function homeAs(page: Page, change: (home: Home) => Home) {
  type Connection = {
    pageHomeAs?: (page: Page, change: (home: Home) => Home, o: { still: boolean }) => Promise<unknown>;
  };
  const connection = (await import("./lighthouse/connection").catch(() => null)) as Connection | null;
  if (connection?.pageHomeAs) return void (await connection.pageHomeAs(page, change, { still: true }));
  await page.route("**/api/home", async (route) => {
    await route.fulfill({ json: change(await (await route.fetch()).json()) });
  });
  const lighthouse = (await import("./lighthouse/test")) as unknown as { streamsAsRequests: (page: Page) => Promise<void> };
  await lighthouse.streamsAsRequests(page);
  await page.route("**/api/stream*", (route) => route.abort());
}

const started = new Set<string>(); // the actors of the apps started, not yet forgotten

/** The App Dock's "New app" menu, open, and its LaTeX editor's box: the one each starts it from. */
export const newAppMenu = (page: Page) => sidebarMenu(page);
export const newEditorBox = (page: Page) =>
  sidebarPopupPage(page).getByRole("dialog", { name: "New LaTeX Editor on its own" });

/** A LaTeX editor started on `repo` as the reader starts an app (Claude Code set up here, the page's stream held back;
 * its agent's session is only made, never run): the list's App Dock, "New app", its "LaTeX Editor…", the project's
 * folder typed in its box and Claude Code picked to run its agent on. An app started so is on its own -- a group of its
 * own, sharing context with none ("self:<its agent>") -- its mark in the Dock, its agent the one attached to its
 * instance, the two one task in the list (the platform's task_links.py): that task's row, the agent's session, the
 * pane's address, and how to put the home back. */
export async function startEditor(page: Page, repo: string) {
  await claudeRuns(page);
  await openActor(page, CLAUDE);
  await openAppsMenu(page);
  await newAppMenu(page).getByRole("menuitem", { name: "LaTeX Editor…", exact: true }).click();
  const box = newEditorBox(page);
  await box.getByRole("textbox", { name: "Folder" }).fill(repo);
  await box.getByRole("button", { name: "Claude Code" }).click();
  await expect(editorPane(page)).toHaveCount(1);
  const src = new URL((await editorPane(page).locator("iframe").getAttribute("src")) || "");
  const gatherer = src.searchParams.get("gatherer") || "";
  const instance = src.searchParams.get("instance") || "";
  const listed = await (await page.request.get(`/api/apps?gatherer=${encodeURIComponent(gatherer)}`)).json();
  const sid: string = (listed.attached[instance] || [])[0] || "";
  expect(sid).toMatch(/^[0-9a-f-]{36}$/);
  expect(gatherer).toBe(`self:${sid}`); // on its own: its agent's group
  started.add(sid);
  atEnd(async (p) => {
    // the test failed before its endEditor: the agent forgotten all the same (the app closed with every app)
    if (started.delete(sid)) await p.request.post("/api/discard", { data: { session_id: sid } });
  });
  // its mark in the Dock (the Sidebar's frame, of an origin of its own: the mark's whole address), and the task of the
  // app and its agent in the list
  const mark = /^(https?:\/\/[^/]+)?\/apps\/mark\/latex\.svg$/;
  await expect(sidebar(page).locator(`.app-dock .dock-entry[data-instance="${instance}"] img.app-mark`)).toHaveAttribute(
    "src",
    mark,
  );
  const actor = sidebar(page).locator(`#agents .agent.task[data-key^="${gatherer}/"]`);
  await expect(actor).toHaveCount(1);
  // the way back to it once the reader has gone elsewhere (its task's row is folded away with the App agents then)
  const dock = sidebar(page).locator(`.app-dock .dock-entry[data-instance="${instance}"] button.dock-app`);
  return { actor, dock, sid, src };
}

/** A run token of agent `sid`'s, as the agent service gives each run it launches one: a call made as an agent -- its
 * MCP server's, as its harness makes it -- carries one (Lighthouse's step 32.3a: one with none is refused). Minted in the
 * test's home (its /api/home's `home`), as Lighthouse's own tests mint one (run_tokens.py's `mint`), with the Python
 * Lighthouse is installed in (LIGHTHOUSE_PYTHON, as playwright.config.ts has it). */
export async function runToken(page: Page, sid: string): Promise<string> {
  const home = String((await (await page.request.get("/api/home")).json()).home || "");
  expect(home).not.toBe("");
  return execFileSync(process.env.LIGHTHOUSE_PYTHON || "python3", [
    "-c",
    "import sys; from lighthouse.agents.execution.runtime import run_tokens; print(run_tokens.mint(sys.argv[1], home=sys.argv[2]))",
    sid,
    home,
  ])
    .toString()
    .trim();
}

/** The home as it was, for the tests after: the app closed, and its agent with it -- an app's own agents are closed
 * with it, and one never messaged (only made, as the tests' are) forgotten (Lighthouse's agents.close, DESIGN.md 44.7), so
 * there is no session of it left to discard. */
export async function endEditor(page: Page, request: APIRequestContext, sid: string, src: URL) {
  await closePanel(page, editorPane(page));
  await expect(editorPane(page)).toHaveCount(0);
  const closed = await request.post("/api/apps/close", {
    data: { gatherer: src.searchParams.get("gatherer"), instance: src.searchParams.get("instance") },
  });
  expect(closed.ok()).toBe(true);
  await expect
    .poll(async () => (await request.post("/api/discard", { data: { session_id: sid } })).text())
    .toContain(`no session ${sid}`);
  started.delete(sid);
}

const SIDEBAR = "#slot-side > .app-pane[data-app=sidebar] > iframe";
/** The list of actors where Lighthouse draws it: the Sidebar's frame, in the list's column -- or, a Lighthouse from before it,
 * the page itself. */
export async function list(page: Page): Promise<Page | FrameLocator> {
  return (await page.locator(SIDEBAR).count()) ? page.frameLocator(SIDEBAR) : page;
}
