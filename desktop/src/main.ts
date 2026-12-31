import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } from "electron";

import { copyFile } from "./clipboard.js";
import { Files } from "./files.js";
import { HOME, Server } from "./server.js";

const RETRY = "toolledger://retry";
const MAX_RESTARTS = 3;
/** Windows does not open links much longer than this. */
const MAX_LINK = 2000;

const own = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const paths = app.isPackaged
  ? { script: join(process.resourcesPath, "server/server.mjs"), web: join(process.resourcesPath, "web"), env: join(process.resourcesPath, "app.env") }
  : { script: own("../../server/dist/server.mjs"), web: own("../../frontend/dist"), env: process.env.ENV_FILE ?? own("../../.env") };

if (app.requestSingleInstanceLock()) void run();
else app.quit();

async function run() {
  const files = new Files(join(app.getPath("userData"), "data"));
  let window: BrowserWindow | null = null;
  let restarts = 0;
  let quitting = false;

  const showPage = (state: "starting" | "problem", message = "") =>
    window?.loadFile(own(`../pages/${state}.html`), { query: { message, log: files.log } });

  async function start() {
    try {
      await showPage("starting");
      await server.start();
      await window?.loadURL(HOME);
    } catch (error) {
      if (quitting) return;
      const message = error instanceof Error ? error.message : String(error);
      files.note(message);
      await showPage("problem", message);
    }
  }
  const server = new Server(paths, files, () => {
    restarts++;
    if (restarts <= MAX_RESTARTS) void start();
    else void showPage("problem", "ToolLedger stopped working.");
  });

  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on("window-all-closed", () => app.quit());
  // Lets a change that is being saved finish, and leaves nothing running.
  app.on("before-quit", (event) => {
    if (quitting) return;
    event.preventDefault();
    quitting = true;
    void server.stop().finally(() => app.quit());
  });

  await app.whenReady();
  files.note(`ToolLedger ${app.getVersion()} started`);
  // The pages need nothing from the PC: no camera, location or notifications.
  session.defaultSession.setPermissionRequestHandler((_page, permission, answer) => answer(permission === "clipboard-sanitized-write"));
  session.defaultSession.setPermissionCheckHandler((_page, permission) => permission === "clipboard-sanitized-write");
  // Closing the app signs out, as this PC may be shared.
  await session.defaultSession.clearStorageData({ storages: ["cookies"] });
  setMenu();

  const { width, height, maximized } = files.readWindow();
  // No backgroundColor: it would be printed in the margins of invoices.
  window = new BrowserWindow({
    width, height, minWidth: 380, minHeight: 500, show: false, title: "ToolLedger", autoHideMenuBar: true,
    webPreferences: { preload: own("preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: false },
  });
  window.once("ready-to-show", () => (maximized ? window?.maximize() : window?.show()));
  const { webContents } = window;
  // The two things a page may ask of the PC. First, to let the user pick a folder, for backups.
  ipcMain.handle("choose-folder", async (event) => {
    if (!window || !isHome(event.senderFrame?.url ?? "")) return null;
    const { canceled, filePaths } = await dialog.showOpenDialog(window, { title: "Where should backups be saved?", buttonLabel: "Save backups here", properties: ["openDirectory", "createDirectory"] });
    return canceled ? null : (filePaths[0] ?? null);
  });
  // Second, to send the invoice it shows: copies it as a PDF and opens the customer's WhatsApp chat, to paste it there.
  ipcMain.handle("send-invoice", async (event, invoice: unknown) => {
    const { number, phone, text } = (invoice ?? {}) as Record<string, unknown>;
    if (!isInvoice(event.senderFrame?.url ?? "") || typeof number !== "string" || typeof phone !== "string" || typeof text !== "string") return "failed";
    try {
      const file = files.saveInvoice(number, await webContents.printToPDF({ preferCSSPageSize: true, printBackground: true }));
      const copied = await copyFile(file).then(() => true, () => false);
      if (!copied) {
        files.note("An invoice could not be copied");
        shell.showItemInFolder(file);
      }
      const chat = `https://wa.me/${phone.replace(/\D/g, "")}`;
      const link = `${chat}?text=${encodeURIComponent(text)}`;
      openOutside(link.length <= MAX_LINK ? link : chat);
      return copied ? "copied" : "saved";
    } catch (error) {
      files.note(`An invoice could not be sent: ${error instanceof Error ? error.message : String(error)}`);
      return "failed";
    }
  });
  webContents.setUserAgent(`${webContents.getUserAgent()} ToolLedgerDesktop/${app.getVersion()}`);
  window.on("close", () => window && files.saveWindow({ ...window.getNormalBounds(), maximized: window.isMaximized() }));
  window.on("closed", () => (window = null));

  // This window shows ToolLedger and nothing else. Every other address opens in the PC's normal browser.
  webContents.on("will-navigate", (event) => {
    if (event.url === RETRY || event.url === `${RETRY}/`) {
      event.preventDefault();
      restarts = 0;
      void server.stop().then(restart);
    } else if (!isHome(event.url)) {
      event.preventDefault();
      openOutside(event.url);
    }
  });
  webContents.on("will-redirect", (event) => {
    if (!isHome(event.url)) event.preventDefault();
  });
  webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: "deny" };
  });
  webContents.on("render-process-gone", (_event, { reason }) => {
    files.note(`The page stopped: ${reason}`);
    if (!quitting) webContents.reload();
  });
  await start();

  async function restart() {
    server.resume();
    await start();
  }
}

const isHome = (url: string) => URL.canParse(url) && new URL(url).origin === HOME;
const isInvoice = (url: string) => isHome(url) && new URL(url).pathname.endsWith("/print");

function openOutside(url: string) {
  // Never file: or a program's own address, which could start something on this PC.
  if (URL.canParse(url) && (["https:", "tel:", "mailto:"].includes(new URL(url).protocol) || isHome(url))) void shell.openExternal(url);
}

/** Hidden until Alt is pressed. It is there for its shortcuts, such as Ctrl+C, F5 and Ctrl and +. */
function setMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: "editMenu" },
      {
        label: "View",
        submenu: [
          { role: "reload" }, { role: "reload", accelerator: "F5", visible: false }, { type: "separator" },
          { role: "zoomIn" }, { role: "zoomIn", accelerator: "CommandOrControl+=", visible: false }, { role: "zoomOut" }, { role: "resetZoom" }, { type: "separator" }, { role: "togglefullscreen" },
        ],
      },
    ]),
  );
}
