const { contextBridge, ipcRenderer } = require("electron");

// Transmis par le processus principal lors de la création de la fenêtre.
const urlArg = process.argv.find((a) => a.startsWith("--falcon-api-url="));
const backendUrl = urlArg ? urlArg.slice("--falcon-api-url=".length) : null;

contextBridge.exposeInMainWorld("falconDesktop", {
  backendUrl,
  getVersion: () => ipcRenderer.sendSync("app:version"),
  getBackendInfo: () => ipcRenderer.invoke("backend:info"),
  getUpdateState: () => ipcRenderer.invoke("updates:state"),
  checkForUpdates: () => ipcRenderer.invoke("updates:check"),
  installUpdate: () => ipcRenderer.invoke("updates:install"),
  openWorkflowsFolder: () => ipcRenderer.invoke("workflows:open-folder"),
  openExternal: (url) => ipcRenderer.invoke("app:open-external", url),
  on: (channel, callback) => {
    const listener = (_event, ...args) => callback(...args);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
});
