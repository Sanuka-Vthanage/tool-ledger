import { execFile } from "node:child_process";
import { join } from "node:path";

/** Copies a file, as Ctrl+C in Explorer does. Electron can copy text and pictures, but not files. */
export function copyFile(path: string): Promise<void> {
  const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32\\WindowsPowerShell\\v1.0\\powershell.exe");
  // The path goes in as a variable, so that nothing in it can be read as a command.
  const command = "$ErrorActionPreference = 'Stop'; Set-Clipboard -LiteralPath $env:TOOLLEDGER_FILE";
  return new Promise((resolve, reject) => {
    execFile(powershell, ["-NoProfile", "-NonInteractive", "-Command", command], { env: { ...process.env, TOOLLEDGER_FILE: path }, windowsHide: true, timeout: 10_000 }, (error) => (error ? reject(error) : resolve()));
  });
}
