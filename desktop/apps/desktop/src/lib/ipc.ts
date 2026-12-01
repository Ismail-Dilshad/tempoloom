// The typed bridge to the Rust shell. Every call the interface makes to the engine goes through here,
// so the rest of the code never calls `invoke` with a bare string. In a plain browser (vite dev without
// Tauri) the calls answer null, so the interface still opens for design work.
import {invoke, isTauri} from '@tauri-apps/api/core';

export interface AppInfo {
  version: string;
  projectFormat: number;
  editorTools: number;
}

export async function appInfo(): Promise<AppInfo | null> {
  if (!isTauri()) return null;
  return invoke<AppInfo>('app_info');
}
