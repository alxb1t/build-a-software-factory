import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const APP = join(ROOT, "app");
const WIDTH = 1280;
const SHOWN_WIDTH = 720;

const SHOTS = [
  { file: "menu.jpg", title: "The menu", of: "#menu", act: async () => {} },
  {
    file: "sorted.jpg",
    title: "Sorted by price, low to high",
    of: "#menu",
    act: async (page) => {
      const labels = await page.locator("#dish-sort option").allTextContents();
      const label = labels.find((text) => /low to high/i.test(text));
      if (!label) throw new Error("no sort option for price, low to high");
      await page.locator("#dish-sort").selectOption({ label });
    },
  },
  {
    file: "search.jpg",
    title: "A search for koulouri",
    of: "#menu",
    act: async (page) => {
      await page.locator("input[placeholder^='Search']").fill("koulouri");
    },
  },
  {
    file: "cart.jpg",
    title: "The cart with three items of two dishes",
    act: async (page) => {
      const add = page.locator("#menu button[aria-label^='Add '][aria-label$=' to cart']");
      await add.nth(0).click();
      await add.nth(0).click();
      await add.nth(1).click();
      await page.locator("button[aria-label^='Open cart']").click();
      await page.locator("[role='dialog']").waitFor();
    },
  },
];

const git = (args, options = {}) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", timeout: 120_000, ...options }).trim();

function originRepo() {
  const url = git(["remote", "get-url", "origin"]);
  const found = url.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/);
  if (!found) throw new Error(`origin is not a GitHub repository: ${url}`);
  return `${found[1]}/${found[2]}`;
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

async function startApp(port) {
  if (!existsSync(join(APP, ".next", "BUILD_ID"))) {
    execFileSync("npm", ["run", "build"], { cwd: APP, stdio: ["ignore", process.stderr, process.stderr] });
  }
  const server = spawn("npx", ["next", "start", "-p", String(port), "-H", "127.0.0.1"], { cwd: APP, stdio: ["ignore", process.stderr, process.stderr], detached: true });
  const stop = () => {
    try {
      process.kill(-server.pid, "SIGTERM");
    } catch {}
  };
  for (let tries = 0; tries < 120; tries++) {
    if (server.exitCode !== null) throw new Error(`the app stopped with exit code ${server.exitCode}`);
    const up = await fetch(`http://127.0.0.1:${port}/`).then((r) => r.ok, () => false);
    if (up) return stop;
    await new Promise((done) => setTimeout(done, 250));
  }
  stop();
  throw new Error("the app did not answer within 30 seconds");
}

async function shoot(url, folder) {
  const browser = await chromium.launch();
  const taken = [];
  try {
    for (const shot of SHOTS) {
      const context = await browser.newContext({ viewport: { width: WIDTH, height: 900 }, reducedMotion: "reduce" });
      const page = await context.newPage();
      try {
        await page.goto(url, { waitUntil: "networkidle" });
        await shot.act(page);
        await page.waitForLoadState("networkidle");
        await page.waitForTimeout(400);
        const path = join(folder, shot.file);
        if (shot.of) await page.locator(shot.of).screenshot({ path, type: "jpeg", quality: 85 });
        else await page.screenshot({ path, type: "jpeg", quality: 85 });
        taken.push(shot);
      } catch (error) {
        console.error(`screenshots: ${shot.file} was not taken: ${error.message.split("\n")[0]}`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  return taken;
}

function publish(folder, taken, branch, head) {
  const entries = taken.map((shot) => `100644 blob ${git(["hash-object", "-w", join(folder, shot.file)])}\t${shot.file}`);
  const tree = git(["mktree"], { input: `${entries.join("\n")}\n` });
  const commit = git(["commit-tree", tree, "-m", `Screenshots of ${branch} at ${head}`]);
  const evidence = `fx-evidence/${branch.replace(/^fx\//, "").replaceAll("/", "-")}`;
  git(["push", "-q", "--force", "origin", `${commit}:refs/heads/${evidence}`], { env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  return { commit, evidence };
}

async function main() {
  const repo = originRepo();
  const branch = git(["branch", "--show-current"]);
  if (!branch) throw new Error("the checkout is on no branch");
  const head = git(["rev-parse", "--short", "HEAD"]);
  const folder = mkdtempSync(join(tmpdir(), "shots-"));
  try {
    const port = await freePort();
    const stop = await startApp(port);
    let taken;
    try {
      taken = await shoot(`http://127.0.0.1:${port}/`, folder);
    } finally {
      stop();
    }
    if (taken.length === 0) throw new Error("no screenshot was taken");
    const { commit, evidence } = publish(folder, taken, branch, head);
    const image = (shot) => `**${shot.title}**\n\n<img src="https://github.com/${repo}/raw/${commit}/${shot.file}" width="${SHOWN_WIDTH}" alt="${shot.title}">`;
    console.log([
      `The built app at \`${head}\`, in a window ${WIDTH} pixels wide. The images are on the branch \`${evidence}\`, which is never merged.`,
      ...taken.map(image),
    ].join("\n\n"));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`screenshots: ${error.message}`);
  process.exit(1);
});
