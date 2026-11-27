const { spawnSync, execFile } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const BRAVE_NIGHTLY_APP = "/Applications/Brave Browser Nightly.app";

const BACKGROUND_FLAGS = [
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
  "--disable-background-timer-throttling",
];

async function waitForDevToolsPort(userDataDir, timeoutMs) {
  const file = path.join(userDataDir, "DevToolsActivePort");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const port = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n")[0] : "";
    if (port) return port;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`DevTools port did not open (${file})`);
}

async function launchBackground(chromium, opts = {}) {
  const app = opts.app || BRAVE_NIGHTLY_APP;
  const userDataDir = opts.userDataDir || fs.mkdtempSync(path.join(os.tmpdir(), "bg-browser-"));
  const extensions = [].concat(opts.extension || []);
  const extArgs = extensions.length
    ? [`--disable-extensions-except=${extensions.join(",")}`, `--load-extension=${extensions.join(",")}`]
    : [];

  const res = spawnSync("open", [
    "-g",
    "-n",
    "-a",
    app,
    "--args",
    `--user-data-dir=${userDataDir}`,
    "--remote-debugging-port=0",
    "--no-first-run",
    "--no-default-browser-check",
    "--no-startup-window",
    ...BACKGROUND_FLAGS,
    ...extArgs,
    ...(opts.args || []),
  ]);
  if (res.status !== 0) throw new Error(`open failed: ${res.stderr}`);

  const port = await waitForDevToolsPort(userDataDir, 20000);
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const context = browser.contexts()[0];
  const cdp = await browser.newBrowserCDPSession();

  async function openPage(url = "about:blank", size) {
    const pagePromise = context.waitForEvent("page", { timeout: 20000 });
    const { targetId } = await cdp.send("Target.createTarget", {
      url,
      newWindow: true,
      background: true,
    });
    const page = await pagePromise;
    await page.waitForLoadState("load");
    if (size) await resizeViewport(targetId, page, size.width, size.height);
    return page;
  }

  async function resizeViewport(targetId, page, width, height) {
    const { windowId, bounds } = await cdp.send("Browser.getWindowForTarget", { targetId });
    const [iw, ih] = await page.evaluate(() => [innerWidth, innerHeight]);
    await cdp.send("Browser.setWindowBounds", {
      windowId,
      bounds: { width: bounds.width + width - iw, height: bounds.height + height - ih },
    });
    await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height], {
      timeout: 10000,
    });
  }

  async function serviceWorker() {
    return (
      context.serviceWorkers()[0] ||
      (await context.waitForEvent("serviceworker", { timeout: 20000 }))
    );
  }

  async function close() {
    await cdp.send("Browser.close").catch(() => {});
  }

  return { browser, context, cdp, userDataDir, openPage, serviceWorker, close };
}

function frontmostApp() {
  return new Promise((resolve) => {
    execFile(
      "osascript",
      ["-e", 'tell application "System Events" to get name of first process whose frontmost is true'],
      (_err, stdout) => resolve(String(stdout).trim()),
    );
  });
}

module.exports = { launchBackground, frontmostApp, BRAVE_NIGHTLY_APP };
