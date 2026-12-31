/** What pages can ask the desktop app for. The frontend knows it as window.toolledger; see frontend/src/lib/desktop.ts. */
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("toolledger", {
  chooseFolder: () => ipcRenderer.invoke("choose-folder") as Promise<string | null>,
  sendInvoice: (invoice: { number: string; phone: string; text: string }) => ipcRenderer.invoke("send-invoice", invoice) as Promise<"copied" | "saved" | "failed">,
});
