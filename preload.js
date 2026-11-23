/**
 * The status page's only two powers: open the logs folder, and restart Rumi.
 * Rumi's own pages (wizard, console) are served from 127.0.0.1 and get nothing.
 */
const { contextBridge, ipcRenderer } = require('electron');

if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('rumiDesktop', {
    openLogs: () => ipcRenderer.send('desktop:open-logs'),
    restart: () => ipcRenderer.send('desktop:restart'),
  });
}
