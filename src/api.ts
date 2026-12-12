import { invoke } from "@tauri-apps/api/core";

export type Session = [name: string | null, content: string, dirty: boolean] | null;
export const api = {
  loadSession: () => invoke<Session>("load_session"),
  autosave: (content: string) => invoke<void>("autosave", { content }),
  newProject: () => invoke<void>("new_project"),
  openProject: () => invoke<{ name: string | null; content: string } | null>("open_project"),
  saveProject: (content: string, name: string) => invoke<string | null>("save_project", { content, name }),
  saveProjectAs: (content: string, name: string) => invoke<string | null>("save_project_as", { content, name }),
  exportFolder: (base: string, datas: string[]) => invoke<string | null>("export_folder", { base, datas }),
  exportFile: (kind: "png" | "pdf", data: string, name: string) => invoke<string | null>("export_file", { kind, data, name }),
};
