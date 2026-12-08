const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("splash", {
  onStatus: (callback) => {
    ipcRenderer.on("splash:status", (_event, text) => callback(text));
  },
});
