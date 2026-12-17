// Who changed the paper on Overleaf, in the LaTeX editor's header (panel/overleaf.js): its Overleaf button and the
// initials of each co-author who changed the project there, each kept from one header to the next (lighthouse-fileedit's
// edKeep) -- the header is drawn again every few seconds and at each edit, and a control made anew between a press and
// its release would take that click away. Here it is drawn again at each press itself, every time. Overleaf is stood in
// for by the panel's requests to its backend (overleaf, overleaf/files, overleaf/changes), answered here: a project
// linked and signed in, and a co-author who changed one of its files a minute ago. Its menu says who changed the file
// open -- with none open, the project -- as Overleaf's history has it, whether or not their change is in the file here.
// It also lists the reader's Overleaf projects (overleaf/projects), each with where it is here: one opened from it (the
// tree moved to its folder, its main.tex open, and the project asked for that folder), one not here pointing to
// Overleaf's own Dropbox sync. A list come late, once its account is signed out, is not shown.
import fs from "node:fs";
import path from "node:path";
import type { Route } from "@playwright/test";
import * as lighthouse from "./lighthouse/test";
import { expect, test } from "./lighthouse/test";
import { NOW } from "./lighthouse/home";
import { editorPanel, endEditor, project, startEditor } from "./latex-home";

// The apps' frames in one process in Chrome (Lighthouse's oneProcess): the editor closed by its row's card (endEditor's
// closePanel) is a hover from the page into the Sidebar's frame -- the list, where Lighthouse draws it -- and on to its
// card's popup, which Playwright's pointer does not carry across processes. A Lighthouse from before the Sidebar ships none,
// and needs none: its list is the page's own.
(lighthouse as { oneProcess?: () => void }).oneProcess?.();

test("its Overleaf button and a co-author's initials take their click though the header is drawn again between press and release", async ({
  page,
  request,
}) => {
  const { repo } = project();
  fs.writeFileSync(path.join(repo, "paper.tex"), "\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n");
  fs.writeFileSync(path.join(repo, "intro.tex"), "Intro.\n");
  const ada = { id: "u1", name: "Ada Lovelace", at: NOW - 60, files: 1, path: path.join(repo, "intro.tex") };
  const answer = (json: unknown) => (route: Route) => route.fulfill({ json });
  await page.route(
    (u) => u.pathname === "/api/overleaf",
    answer({ signed_in: { email: "me@example.com", user_id: "me" }, project: { id: "p1", name: "Paper", how: "set" } }),
  );
  await page.route((u) => u.pathname === "/api/overleaf/files", answer({ files: { [ada.path]: [ada] }, people: [ada] }));
  await page.route((u) => u.pathname === "/api/overleaf/changes", answer({ lines: [], people: [] }));
  const { sid, src } = await startEditor(page, repo);
  const panel = editorPanel(page);
  await panel.locator(".ed-row", { hasText: "paper.tex" }).first().click();
  await expect(panel.locator(".cm-content")).toContainText("Hello.");
  await expect(panel.locator(".ed-head .ed-status")).toHaveText("Saved");

  // from now on each press in the header draws it again (edHead) before anything else has it
  const frame = page.frames().find((f) => f.url().startsWith(src.origin))!;
  await frame.evaluate(async (module) => {
    const { edHead } = (await import(module)) as { edHead: () => void };
    const w = window as unknown as { pressed: number };
    w.pressed = 0;
    document.querySelector(".ed-head")!.addEventListener(
      "mousedown",
      () => {
        w.pressed++;
        edHead();
      },
      true,
    );
  }, "/api/fileedit/editor.js");
  const presses = () => frame.evaluate(() => (window as unknown as { pressed: number }).pressed);

  // the Overleaf button: its menu opened, and closed again
  const button = panel.locator(".ed-head .ed-ol-btn");
  await button.click();
  await expect(panel.locator(".ed-olpop")).toContainText("Project: Paper");
  await button.click();
  await expect(panel.locator(".ed-olpop")).toHaveCount(0);
  // a co-author's initials: their latest change opened, in another file
  const initials = panel.locator(".ed-head .ed-ol-people .ed-ol-who");
  await expect(initials).toHaveText("AL");
  await initials.click();
  await expect(panel.locator(".ed-head .ed-path")).toContainText("intro.tex");
  await expect(panel.locator(".cm-content")).toContainText("Intro.");
  expect(await presses()).toBe(3);
  await endEditor(page, request, sid, src);
});

test("its Overleaf menu says who changed the file there from Overleaf's history, their change in the file here yet or not", async ({
  page,
  request,
}) => {
  const { repo } = project();
  fs.writeFileSync(path.join(repo, "paper.tex"), "\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n");
  fs.writeFileSync(path.join(repo, "intro.tex"), "Intro.\n");
  const ada = { id: "u1", name: "Ada Lovelace", at: NOW - 60, files: 1, path: path.join(repo, "intro.tex") };
  let history: { files: Record<string, object[]>; people: object[] } = { files: {}, people: [] };
  await page.route(
    (u) => u.pathname === "/api/overleaf",
    (route: Route) =>
      route.fulfill({
        json: { signed_in: { email: "me@example.com", user_id: "me" }, project: { id: "p1", name: "Paper", how: "set" } },
      }),
  );
  await page.route((u) => u.pathname === "/api/overleaf/files", (route: Route) => route.fulfill({ json: history }));
  // none of her lines here: Dropbox hasn't brought her change yet
  await page.route((u) => u.pathname === "/api/overleaf/changes", (route: Route) =>
    route.fulfill({ json: { lines: [], people: [] } }),
  );
  const { sid, src } = await startEditor(page, repo);
  const panel = editorPanel(page);
  const button = panel.locator(".ed-head .ed-ol-btn");
  const menu = panel.locator(".ed-olpop");

  // no file open: the project's
  await button.click();
  await expect(menu).toContainText("No one else changed this project on Overleaf in the last");
  // her change come in while it is open (overleaf/files, asked every few seconds): drawn again, saying so
  history = { files: { [ada.path]: [ada] }, people: [ada] };
  await expect(menu).toContainText("Changed on Overleaf in the last", { timeout: 15_000 });
  await expect(menu).toContainText("Ada Lovelace, 1 file, last edit");
  await button.click();
  await expect(menu).toHaveCount(0);
  // her file open: her change, from Overleaf's history, not in the file here yet
  await panel.locator(".ed-row", { hasText: "intro.tex" }).first().click();
  await expect(panel.locator(".cm-content")).toContainText("Intro.");
  await button.click();
  await expect(menu).toContainText("Changed this file on Overleaf in the last");
  await expect(menu).toContainText("Ada Lovelace, last edit");
  await expect(menu).toContainText("(not in your copy of the file yet)");
  await button.click();
  // a file she didn't change
  await panel.locator(".ed-row", { hasText: "paper.tex" }).first().click();
  await expect(panel.locator(".cm-content")).toContainText("Hello.");
  await button.click();
  await expect(menu).toContainText("No one else changed this file on Overleaf in the last");
  await button.click();
  await endEditor(page, request, sid, src);
});

test("its Overleaf menu lists the reader's projects, each where it is here: one opened from it, one not here pointing to Overleaf's Dropbox sync", async ({
  page,
  request,
}) => {
  const { repo } = project();
  fs.writeFileSync(path.join(repo, "paper.tex"), "\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n");
  const thesis = project().repo; // another project's folder: its Dropbox copy
  fs.writeFileSync(path.join(thesis, "main.tex"), "\\documentclass{article}\n\\begin{document}\nThe thesis.\n\\end{document}\n");
  const pat = { id: "u2", name: "Pat Lee", email: "pat@x.edu" };
  const roots: string[] = [];
  await page.route(
    (u) => u.pathname === "/api/overleaf",
    (route: Route) => {
      const root = new URL(route.request().url()).searchParams.get("root") || "";
      roots.push(root);
      return route.fulfill({
        json: {
          signed_in: { email: "me@example.com", user_id: "me" },
          project: root === thesis ? { id: "p2", name: "Thesis", how: "auto", root: thesis } : null,
          synced: root === thesis ? "Thesis" : null,
        },
      });
    },
  );
  await page.route((u) => u.pathname === "/api/overleaf/files", (route: Route) => route.fulfill({ json: { files: {}, people: [] } }));
  await page.route((u) => u.pathname === "/api/overleaf/changes", (route: Route) =>
    route.fulfill({ json: { lines: [], people: [] } }),
  );
  await page.route((u) => u.pathname === "/api/overleaf/projects", (route: Route) =>
    route.fulfill({
      json: {
        user_id: "me",
        dropbox: "/Users/me/Dropbox/Apps/Overleaf",
        stale: false,
        at: NOW,
        projects: [
          { id: "p2", name: "Thesis", access: "owner", updated: NOW - 120, by: pat, url: "https://www.overleaf.com/project/p2",
            folder: { path: thesis, how: "dropbox", main: path.join(thesis, "main.tex") } },
          { id: "p3", name: "Grant proposal", access: "readWrite", updated: 0, by: null,
            url: "https://www.overleaf.com/project/p3", folder: null },
        ],
      },
    }),
  );
  const { sid, src } = await startEditor(page, repo);
  const panel = editorPanel(page);
  const button = panel.locator(".ed-head .ed-ol-btn");
  const menu = panel.locator(".ed-olpop");
  const rows = menu.locator(".ed-ol-proj");

  await button.click();
  await expect(menu).toContainText("Your projects");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Thesis");
  await expect(rows.nth(0)).toContainText("by Pat Lee · in your Dropbox");
  await expect(rows.nth(1)).toContainText("Grant proposal");
  await expect(rows.nth(1)).toContainText("not on this machine");
  await expect(rows.nth(1).locator("a")).toHaveAttribute("href", "https://www.overleaf.com/project/p3");
  await expect(menu.locator(".ed-ol-pnote")).toContainText("1 of them isn't on this machine");
  await expect(menu.locator(".ed-ol-pnote a")).toHaveAttribute("href", "https://www.overleaf.com/user/settings");
  // found by typing
  const find = menu.locator(".ed-ol-find");
  await find.fill("gra");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Grant proposal");
  await find.fill("nothing like it");
  await expect(rows).toHaveCount(0);
  await expect(menu).toContainText("None of your projects is called “nothing like it”.");
  await find.fill("");
  await expect(rows).toHaveCount(2);

  // opened: the tree on its folder, its main.tex open, and the project of that folder asked for
  await rows.nth(0).getByRole("button", { name: "Open Thesis" }).click();
  await expect(menu).toHaveCount(0);
  await expect(panel.locator(".cm-content")).toContainText("The thesis.");
  await expect(panel.locator(".ed-head .ed-path")).toContainText("main.tex");
  await expect.poll(() => roots.includes(thesis)).toBe(true);
  await button.click();
  await expect(menu).toContainText("Project: Thesis (this folder is its Dropbox copy)");
  await expect(rows.nth(0).getByRole("button")).toHaveText("Shown");
  await button.click();
  await endEditor(page, request, sid, src);
});

test("a projects list come late, once its account is signed out, is dropped: no account's projects shown after it", async ({
  page,
  request,
}) => {
  const { repo } = project();
  fs.writeFileSync(path.join(repo, "paper.tex"), "\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n");
  let signedIn = true;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let late = false;
  await page.route(
    (u) => u.pathname === "/api/overleaf",
    (route: Route) =>
      route.fulfill({
        json: signedIn
          ? { signed_in: { email: "a@example.com", user_id: "a" }, project: null, synced: null }
          : { signed_in: null, project: null, synced: null },
      }),
  );
  await page.route(
    (u) => u.pathname === "/api/overleaf/signout",
    (route: Route) => {
      signedIn = false;
      return route.fulfill({ json: { signed_in: null, signing: null } });
    },
  );
  await page.route((u) => u.pathname === "/api/overleaf/files", (route: Route) => route.fulfill({ json: { files: {}, people: [] } }));
  await page.route((u) => u.pathname === "/api/overleaf/changes", (route: Route) =>
    route.fulfill({ json: { lines: [], people: [] } }),
  );
  await page.route(
    (u) => u.pathname === "/api/overleaf/projects",
    async (route: Route) => {
      if (!signedIn) return route.fulfill({ json: { user_id: "", dropbox: null, stale: true, at: 0, projects: [], signed_out: "not signed in" } });
      await held; // account a's list, held until a has signed out
      await route.fulfill({
        json: {
          user_id: "a",
          dropbox: null,
          stale: false,
          at: NOW,
          projects: [{ id: "pa", name: "Account A's paper", access: "owner", updated: 0, by: null,
            url: "https://www.overleaf.com/project/pa", folder: null }],
        },
      });
      late = true;
    },
  );
  const { sid, src } = await startEditor(page, repo);
  const panel = editorPanel(page);
  const button = panel.locator(".ed-head .ed-ol-btn");
  const menu = panel.locator(".ed-olpop");

  await button.click();
  await expect(menu).toContainText("Reading your projects…");
  await menu.getByRole("button", { name: "Sign out" }).click();
  await expect(menu).toContainText("Sign in to Overleaf to see who changed");
  release();
  await expect.poll(() => late).toBe(true);
  await page.waitForTimeout(500); // its answer, handed to the panel, has had its turn
  await expect(menu).not.toContainText("Account A's paper");
  await expect(menu.locator(".ed-ol-projects")).toBeHidden();
  await button.click();
  await button.click(); // the menu opened again: still none of them
  await expect(menu).toContainText("Sign in to Overleaf to see who changed");
  await expect(menu).not.toContainText("Account A's paper");
  await button.click();
  await endEditor(page, request, sid, src);
});
