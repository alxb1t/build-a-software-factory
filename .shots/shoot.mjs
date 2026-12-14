import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const APP = join(ROOT, "app");
const WINDOW = { width: 1280, height: 1800 };
const SHORT = { width: 1280, height: 900 };
const SHOWN = 4;
const TOLERANCE = 32;
const CHANGED_FROM = 40;
const MARGIN = 24;
const ABOVE = 130;
const TALLEST = 640;
const SHORTEST = 300;
const NARROWEST = 460;
const SIDE_BY_SIDE = 900;
const STACKED_FROM = 600;

const search = (text) => async (page) => {
  await page.locator("input[placeholder^='Search']").fill(text);
};
const addToCart = (page) => page.locator("#menu button[aria-label^='Add '][aria-label$=' to cart']");
const openCart = async (page) => {
  await page.locator("button[aria-label^='Open cart']").click();
  await page.locator("[role='dialog']").waitFor();
};

const VIEWS = [
  { title: "The menu", act: async () => {} },
  { title: "A search for koulouri", act: search("koulouri") },
  { title: "A search for frappe, typed without its accent", act: search("frappe") },
  {
    title: "The second page",
    act: async (page) => {
      await page.locator("button[aria-label='Page 2']").click();
    },
  },
  {
    title: "The cart with three items of two dishes",
    window: SHORT,
    act: async (page) => {
      await addToCart(page).nth(0).click();
      await addToCart(page).nth(0).click();
      await addToCart(page).nth(1).click();
      await openCart(page);
    },
  },
  {
    title: "The cart after the button of a dish that is out of stock is pressed",
    window: SHORT,
    act: async (page) => {
      await search("loukoumades")(page);
      await page.waitForLoadState("networkidle");
      await page.locator("#menu button[aria-label*='Loukoumades']").last().click({ force: true, timeout: 2000 }).catch(() => {});
      await openCart(page);
    },
  },
  {
    title: "Escape pressed while the cart is open",
    window: SHORT,
    act: async (page) => {
      await addToCart(page).nth(0).click();
      await openCart(page);
      await page.keyboard.press("Escape");
    },
  },
];

const sortedBy = (label) => ({
  title: `Sorted by "${label}"`,
  act: async (page) => {
    const labels = await page.locator("#dish-sort option").allTextContents();
    if (labels.includes(label)) await page.locator("#dish-sort").selectOption({ label });
  },
});

const git = (args, options = {}) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", timeout: 120_000, maxBuffer: 1024 ** 3, ...options });

function originRepo() {
  const url = git(["remote", "get-url", "origin"]).trim();
  const found = url.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/);
  if (!found) throw new Error(`origin is not a GitHub repository: ${url}`);
  return `${found[1]}/${found[2]}`;
}

function baseOf(head) {
  for (const ref of ["origin/HEAD", "origin/main", "main"]) {
    try {
      const base = git(["merge-base", head, ref], { stdio: ["ignore", "pipe", "ignore"] }).trim();
      if (base) return base;
    } catch {}
  }
  throw new Error("no default branch to compare with");
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function run(bin, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, stdio: ["ignore", "ignore", "pipe"] });
    let errors = "";
    child.stderr.on("data", (chunk) => (errors += chunk));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${bin} ${args.join(" ")} failed in ${cwd}: ${errors.trim().split("\n").slice(-5).join("\n")}`))));
  });
}

async function buildAt(commit, folder) {
  mkdirSync(folder, { recursive: true });
  execFileSync("tar", ["-x", "-C", folder], { input: git(["archive", commit, "app"], { encoding: "buffer" }) });
  const app = join(folder, "app");
  symlinkSync(join(APP, "node_modules"), join(app, "node_modules"));
  await run("npx", ["next", "build", "--webpack"], app);
  return app;
}

async function serve(app) {
  const port = await freePort();
  const server = spawn("npx", ["next", "start", "-p", String(port), "-H", "127.0.0.1"], { cwd: app, stdio: "ignore", detached: true });
  const stop = () => {
    try {
      process.kill(-server.pid, "SIGTERM");
    } catch {}
  };
  const url = `http://127.0.0.1:${port}/`;
  for (let tries = 0; tries < 120; tries++) {
    if (server.exitCode !== null) throw new Error(`the app stopped with exit code ${server.exitCode}`);
    if (await fetch(url).then((r) => r.ok, () => false)) return { url, stop };
    await new Promise((done) => setTimeout(done, 250));
  }
  stop();
  throw new Error("the app did not answer within 30 seconds");
}

async function look(browser, url, view) {
  const context = await browser.newContext({ viewport: view.window ?? WINDOW, deviceScaleFactor: 1, reducedMotion: "reduce" });
  try {
    const page = await context.newPage();
    await page.goto(url, { waitUntil: "networkidle" });
    await view.act(page);
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    return `data:image/png;base64,${(await page.screenshot()).toString("base64")}`;
  } finally {
    await context.close();
  }
}

function difference(page, before, after) {
  return page.evaluate(async ([a, b, limit]) => {
    const load = (src) => new Promise((done, failed) => {
      const image = new Image();
      image.onload = () => done(image);
      image.onerror = failed;
      image.src = src;
    });
    const [x, y] = await Promise.all([load(a), load(b)]);
    const width = Math.min(x.width, y.width);
    const height = Math.min(x.height, y.height);
    const pixels = (image) => {
      const context = new OffscreenCanvas(width, height).getContext("2d");
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, width, height).data;
    };
    const p = pixels(x);
    const q = pixels(y);
    let count = 0, left = width, top = height, right = -1, bottom = -1;
    for (let i = 0, n = 0; i < p.length; i += 4, n++) {
      if (Math.abs(p[i] - q[i]) <= limit && Math.abs(p[i + 1] - q[i + 1]) <= limit && Math.abs(p[i + 2] - q[i + 2]) <= limit) continue;
      count++;
      const px = n % width;
      const py = (n - px) / width;
      if (px < left) left = px;
      if (px > right) right = px;
      if (py < top) top = py;
      if (py > bottom) bottom = py;
    }
    return { count, left, top, right, bottom, width, height };
  }, [before, after, TOLERANCE]);
}

function frame(d) {
  const within = (wanted, size, limit) => Math.max(0, Math.min(Math.round(wanted), limit - size));
  const width = Math.min(Math.max(d.right - d.left + 1 + 2 * MARGIN, NARROWEST), d.width);
  const left = within((d.left + d.right) / 2 - width / 2, width, d.width);
  if (width < STACKED_FROM) {
    const height = Math.min(d.height, SIDE_BY_SIDE);
    return { left, width, height, top: within((d.top + d.bottom) / 2 - height / 2, height, d.height) };
  }
  const height = Math.min(Math.max(d.bottom - d.top + 1 + ABOVE + MARGIN, SHORTEST), TALLEST, d.height);
  return { left, width, height, top: within(d.top - ABOVE, height, d.height) };
}

async function pair(page, before, after, box, path) {
  const stacked = box.width >= STACKED_FROM;
  const side = (label, colour, src) => `
    <figure>
      <figcaption style="background:${colour}">${label}</figcaption>
      <div class="crop"><img src="${src}"></div>
    </figure>`;
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    body { margin: 0; background: #fff; font: 600 20px/1 system-ui, sans-serif; }
    #pair { display: inline-flex; flex-direction: ${stacked ? "column" : "row"}; gap: 16px; padding: 16px; background: #fff; }
    figure { margin: 0; border: 2px solid #d0d7de; border-radius: 8px; overflow: hidden; }
    figcaption { color: #fff; padding: 10px 14px; }
    .crop { width: ${box.width}px; height: ${box.height}px; overflow: hidden; position: relative; }
    .crop img { position: absolute; left: ${-box.left}px; top: ${-box.top}px; }
  </style><div id="pair">${side("Before", "#b3261e", before)}${side("After", "#1a7f37", after)}</div>`);
  for (const image of await page.locator("#pair img").all()) await image.evaluate((element) => element.decode());
  await page.locator("#pair").screenshot({ path, type: "jpeg", quality: 88 });
}

function publish(folder, files, branch, head) {
  const entries = files.map((file) => `100644 blob ${git(["hash-object", "-w", join(folder, file)]).trim()}\t${file}`);
  const tree = git(["mktree"], { input: `${entries.join("\n")}\n` }).trim();
  const commit = git(["commit-tree", tree, "-m", `Screenshots of ${branch} at ${head}`]).trim();
  const evidence = `fx-evidence/${branch.replace(/^fx\//, "").replaceAll("/", "-")}`;
  git(["push", "-q", "--force", "origin", `${commit}:refs/heads/${evidence}`], { env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  return { commit, evidence };
}

async function main() {
  const repo = originRepo();
  const branch = git(["branch", "--show-current"]).trim();
  if (!branch) throw new Error("the checkout is on no branch");
  const head = git(["rev-parse", "HEAD"]).trim();
  const base = baseOf(head);
  const short = (commit) => commit.slice(0, 7);
  if (base === head) {
    console.log(`Nothing to compare: \`${short(head)}\` is on the default branch.`);
    return;
  }

  const folder = mkdtempSync(join(tmpdir(), "shots-"));
  const stops = [];
  let browser;
  try {
    const [beforeApp, afterApp] = await Promise.all([buildAt(base, join(folder, "before")), buildAt(head, join(folder, "after"))]);
    const [before, after] = await Promise.all([serve(beforeApp), serve(afterApp)]);
    stops.push(before.stop, after.stop);
    browser = await chromium.launch();

    const probe = await (await browser.newContext({ viewport: WINDOW, deviceScaleFactor: 1 })).newPage();
    await probe.goto(after.url, { waitUntil: "networkidle" });
    const sorts = (await probe.locator("#dish-sort option").allTextContents()).slice(1);
    const views = [VIEWS[0], ...sorts.map(sortedBy), ...VIEWS.slice(1)];

    const changed = [];
    let compared = 0;
    for (const view of views) {
      try {
        const [was, is] = await Promise.all([look(browser, before.url, view), look(browser, after.url, view)]);
        compared++;
        const d = await difference(probe, was, is);
        if (d.count >= CHANGED_FROM) changed.push({ view, was, is, d });
      } catch (error) {
        console.error(`screenshots: "${view.title}" was not compared: ${error.message.split("\n")[0]}`);
      }
    }
    if (compared === 0) throw new Error("no view could be compared");

    const said = `The built app before the change, at \`${short(base)}\`, and after it, at \`${short(head)}\`: the same steps in both, in a window ${WINDOW.width} pixels wide.`;
    if (changed.length === 0) {
      console.log(`${said}\n\nNone of the ${compared} views that were compared looks different after the change.`);
      return;
    }

    const shown = changed.slice(0, SHOWN);
    const files = [];
    for (const [i, { was, is, d }] of shown.entries()) {
      const file = `view-${i + 1}.jpg`;
      await pair(probe, was, is, frame(d), join(folder, file));
      files.push(file);
    }
    const { commit, evidence } = publish(folder, files, branch, short(head));
    const more = changed.slice(SHOWN).map((c) => c.view.title);
    console.log([
      `${said} Of ${compared} views, ${changed.length} ${changed.length === 1 ? "looks" : "look"} different; each picture shows the part that changed. The images are on the branch \`${evidence}\`, which is never merged.`,
      ...shown.map(({ view }, i) => `**${view.title}**\n\n<img src="https://github.com/${repo}/raw/${commit}/${files[i]}" alt="${view.title.replaceAll('"', "'")}, before and after">`),
      ...(more.length > 0 ? [`Also different, not shown: ${more.join("; ")}.`] : []),
    ].join("\n\n"));
  } finally {
    await browser?.close().catch(() => {});
    for (const stop of stops) stop();
    rmSync(folder, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`screenshots: ${error.message}`);
  process.exit(1);
});
