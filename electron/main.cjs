"use strict";

const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require("electron");
const { autoUpdater } = require("electron-updater");
const { spawn } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const net = require("net");
const path = require("path");

const isDev = !app.isPackaged;
const REPO_ROOT = path.join(__dirname, "..");
const GITHUB_URL = "https://github.com/imaginbox/falcon-studio";
const BACKEND_FILES = ["server.py", "video_utils.py", "llm_director.py", "comfy_bridge.py", "requirements.txt"];

// Le backend est copié dans le dossier utilisateur : ses dossiers workflows/,
// outputs/ et temp/ doivent rester accessibles en écriture après installation.
const SOURCE_BACKEND = isDev
  ? path.join(REPO_ROOT, "backend")
  : path.join(process.resourcesPath, "backend");
const USER_BACKEND = path.join(app.getPath("userData"), "backend");
const VENV_DIR = path.join(USER_BACKEND, ".venv");
const VENV_PYTHON =
  process.platform === "win32"
    ? path.join(VENV_DIR, "Scripts", "python.exe")
    : path.join(VENV_DIR, "bin", "python");
const READY_FILE = path.join(USER_BACKEND, ".deps-ready");
const LOG_FILE = path.join(app.getPath("userData"), "falcon-desktop.log");

let splash = null;
let mainWindow = null;
let backendChild = null;
let apiUrl = null;
let backendReady = false;
let updateState = {
  state: "idle", // idle | checking | available | downloading | ready | current | error
  version: null,
  percent: 0,
  error: null,
  lastCheck: null,
};

function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.map((a) => (typeof a === "string" ? a : String(a))).join(" ")}\n`;
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    fs.appendFileSync(LOG_FILE, line);
  } catch {
    /* journal indisponible */
  }
  console.log("[Falcon Studio]", ...args);
}

process.on("uncaughtException", (error) => log("EXCEPTION:", error?.stack || error?.message));
process.on("unhandledRejection", (error) => log("REJECTION:", error?.stack || String(error)));

function setStatus(text) {
  log(text);
  if (splash && !splash.isDestroyed()) splash.webContents.send("splash:status", text);
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

/* ------------------------------------------------------------------ */
/* Fenêtres                                                            */
/* ------------------------------------------------------------------ */

function createSplash() {
  splash = new BrowserWindow({
    width: 420,
    height: 320,
    frame: false,
    resizable: false,
    center: true,
    backgroundColor: "#070709",
    webPreferences: {
      preload: path.join(__dirname, "splash-preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  splash.loadFile(path.join(__dirname, "splash.html"));
}

function createMainWindow() {
  const iconPath = path.join(REPO_ROOT, "build", "icon.png");
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: "#070709",
    title: "Falcon Studio",
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      additionalArguments: apiUrl ? [`--falcon-api-url=${apiUrl}`] : [],
    },
  });

  if (isDev) {
    mainWindow.loadURL(process.env.FALCON_DEV_URL || "http://127.0.0.1:5173");
  } else {
    mainWindow.loadFile(path.join(REPO_ROOT, "dist", "index.html"));
  }

  mainWindow.once("ready-to-show", () => {
    if (splash && !splash.isDestroyed()) splash.destroy();
    splash = null;
    mainWindow.show();
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function buildMenu() {
  const template = [
    {
      label: "Fichier",
      submenu: [{ label: "Fermer", accelerator: "CmdOrCtrl+W", click: () => mainWindow?.close() }],
    },
    {
      label: "Édition",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "Affichage",
      submenu: [
        { role: "reload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Aide",
      submenu: [
        {
          label: "Vérifier les mises à jour",
          click: () => {
            if (app.isPackaged) autoUpdater.checkForUpdates().catch((e) => log("update:", e.message));
            else dialog.showMessageBoxSync({ type: "info", message: "Les mises à jour sont actives dans la version installée." });
          },
        },
        { label: "Dépôt GitHub", click: () => shell.openExternal(GITHUB_URL) },
        { type: "separator" },
        { label: `Version ${app.getVersion()}`, enabled: false },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ------------------------------------------------------------------ */
/* Utilitaires                                                         */
/* ------------------------------------------------------------------ */

function runCommand(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      windowsHide: true,
      cwd: options.cwd,
      env: { ...process.env, ...(options.env || {}) },
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d) => (stdout += d.toString()));
    child.stderr?.on("data", (d) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`${cmd} (code ${code}) — ${stderr.slice(-500)}`));
    });
  });
}

function probe(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 400);
    });
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
    req.on("error", () => resolve(false));
  });
}

function findFreePort(start, end = start + 12) {
  return new Promise((resolve, reject) => {
    const tryPort = (port) => {
      if (port > end) return reject(new Error("Aucun port libre pour le backend"));
      const server = net.createServer();
      server.once("error", () => tryPort(port + 1));
      server.once("listening", () => server.close(() => resolve(port)));
      server.listen(port, "127.0.0.1");
    };
    tryPort(start);
  });
}

async function waitForHealth(url, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await probe(`${url}/health`)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

async function findBasePython() {
  const candidates =
    process.platform === "win32"
      ? [[VENV_PYTHON], ["py", "-3"], ["python"]]
      : [[VENV_PYTHON], ["python3"], ["python"]];

  for (const [cmd, ...args] of candidates) {
    if (cmd === VENV_PYTHON && !fs.existsSync(cmd)) continue;
    try {
      const out = await runCommand(cmd, [...args, "--version"]);
      if (/Python 3\.\d+/.test(out)) return { cmd, args };
    } catch {
      /* candidat suivant */
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Backend local                                                       */
/* ------------------------------------------------------------------ */

function copyBackendSources() {
  fs.mkdirSync(USER_BACKEND, { recursive: true });
  for (const file of BACKEND_FILES) {
    const src = path.join(SOURCE_BACKEND, file);
    const dst = path.join(USER_BACKEND, file);
    if (!fs.existsSync(src)) continue;
    const data = fs.readFileSync(src);
    const current = fs.existsSync(dst) ? fs.readFileSync(dst) : null;
    if (!current || !current.equals(data)) fs.writeFileSync(dst, data);
  }
}

async function prepareBackend() {
  setStatus("Préparation du moteur local…");
  copyBackendSources();

  const python = await findBasePython();
  if (!python) {
    throw new Error(
      "Python 3.10+ est introuvable sur cet ordinateur.\n\nInstallez Python depuis https://www.python.org/downloads/ puis relancez Falcon Studio.\n(L'application restera utilisable en mode aperçu.)",
    );
  }

  if (!fs.existsSync(VENV_PYTHON)) {
    setStatus("Création de l'environnement Python…");
    await runCommand(python.cmd, [...python.args, "-m", "venv", VENV_DIR]);
  }

  const requirements = fs.readFileSync(path.join(USER_BACKEND, "requirements.txt"));
  const hash = crypto.createHash("sha256").update(requirements).digest("hex");
  const ready = fs.existsSync(READY_FILE) ? fs.readFileSync(READY_FILE, "utf8").trim() : "";
  if (ready !== hash) {
    setStatus("Installation des dépendances (première exécution)…");
    await runCommand(VENV_PYTHON, ["-m", "pip", "install", "--upgrade", "pip", "-q"]);
    await runCommand(VENV_PYTHON, [
      "-m",
      "pip",
      "install",
      "-r",
      path.join(USER_BACKEND, "requirements.txt"),
      "-q",
    ]);
    fs.writeFileSync(READY_FILE, hash);
  }

  // Réutilise un backend déjà démarré (lancement via start.bat, par exemple).
  const defaultUrl = "http://127.0.0.1:8000";
  if (await probe(`${defaultUrl}/health`)) {
    backendReady = true;
    setStatus("Connexion au backend existant");
    return defaultUrl;
  }

  const port = await findFreePort(8000);
  const url = `http://127.0.0.1:${port}`;
  setStatus("Démarrage du backend…");

  backendChild = spawn(
    VENV_PYTHON,
    ["-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", String(port), "--log-level", "warning"],
    {
      cwd: USER_BACKEND,
      windowsHide: true,
      env: { ...process.env, PYTHONUNBUFFERED: "1" },
    },
  );
  backendChild.stdout?.on("data", (d) => log("backend:", d.toString().trim()));
  backendChild.stderr?.on("data", (d) => log("backend:", d.toString().trim()));
  backendChild.on("exit", (code) => {
    log("backend terminé (code " + code + ")");
    backendChild = null;
  });

  backendReady = await waitForHealth(url);
  setStatus(backendReady ? "Moteur local prêt" : "Mode aperçu — backend indisponible");
  return url;
}

function killBackend() {
  if (!backendChild || !backendChild.pid) return;
  const pid = backendChild.pid;
  if (process.platform === "win32") {
    spawn("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true });
  } else {
    backendChild.kill("SIGTERM");
  }
  backendChild = null;
}

/* ------------------------------------------------------------------ */
/* Mises à jour                                                        */
/* ------------------------------------------------------------------ */

function publishUpdate(patch) {
  updateState = { ...updateState, ...patch };
  sendToRenderer("update:state", updateState);
}

function setupUpdates() {
  if (!app.isPackaged) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  // Le fichier .blockmap publié avec chaque release permet un téléchargement
  // incrémental : seuls les blocs modifiés sont récupérés.
  autoUpdater.disableDifferentialDownload = false;
  autoUpdater.setFeedURL({ provider: "github", owner: "imaginbox", repo: "falcon-studio", releaseType: "release" });

  autoUpdater.on("checking-for-update", () => {
    log("vérification des mises à jour…");
    publishUpdate({ state: "checking" });
  });
  autoUpdater.on("update-available", (info) => {
    log("mise à jour disponible:", info.version);
    publishUpdate({ state: "available", version: info.version, percent: 0, error: null });
  });
  autoUpdater.on("update-not-available", () => {
    publishUpdate({ state: "current", version: app.getVersion(), percent: 0, error: null, lastCheck: new Date().toISOString() });
  });
  autoUpdater.on("download-progress", (p) => {
    publishUpdate({ state: "downloading", percent: Math.round(p.percent) });
  });
  autoUpdater.on("error", (err) => {
    log("erreur de mise à jour:", err.message);
    publishUpdate({ state: "error", error: err.message });
  });
  autoUpdater.on("update-downloaded", (info) => {
    log("mise à jour téléchargée:", info.version);
    // Plus de boîte de dialogue système : l'application affiche elle-même
    // le bouton de redémarrage (voir UpdateBanner).
    publishUpdate({ state: "ready", version: info.version, percent: 100, error: null, lastCheck: new Date().toISOString() });
  });

  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((e) => log("vérification impossible:", e.message));
  }, 4000);
}

/* ------------------------------------------------------------------ */
/* IPC                                                                 */
/* ------------------------------------------------------------------ */

ipcMain.on("app:version", (event) => {
  event.returnValue = app.getVersion();
});
ipcMain.handle("backend:info", () => ({ apiUrl, ready: backendReady }));
ipcMain.handle("updates:state", () => updateState);
ipcMain.handle("updates:install", () => {
  if (!app.isPackaged) return;
  log("installation de la mise à jour…");
  autoUpdater.quitAndInstall(false, true);
});
ipcMain.handle("updates:check", async () => {
  if (!app.isPackaged) return { skipped: true };
  try {
    const result = await autoUpdater.checkForUpdates();
    return { ok: true, version: result?.updateInfo?.version ?? null };
  } catch (error) {
    publishUpdate({ state: "error", error: error.message });
    return { ok: false, error: error.message };
  }
});
ipcMain.handle("app:open-external", async (_event, target) => {
  try {
    const url = new URL(target);
    if (["http:", "https:"].includes(url.protocol)) await shell.openExternal(url.toString());
  } catch {
    /* ignore */
  }
});
ipcMain.handle("workflows:open-folder", async () => {
  const dir = path.join(app.getPath("userData"), "backend", "workflows");
  fs.mkdirSync(dir, { recursive: true });
  const error = await shell.openPath(dir);
  return { ok: !error, path: dir, error };
});

/* ------------------------------------------------------------------ */
/* Cycle de vie                                                        */
/* ------------------------------------------------------------------ */

app.whenReady().then(async () => {
  log("demarrage de l'application", app.getVersion());
  createSplash();
  buildMenu();

  try {
    apiUrl = await prepareBackend();
  } catch (error) {
    log("backend non disponible:", error.message);
    dialog.showMessageBoxSync({
      type: "warning",
      title: "Backend indisponible",
      message: error.message,
      buttons: ["Continuer en mode aperçu"],
    });
    apiUrl = null;
  }

  createMainWindow();
  setupUpdates();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
app.on("before-quit", killBackend);
