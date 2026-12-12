//! Gantty: files, dialogs and export live here. The web view never supplies file paths:
//! it only sends project text, and Rust shows the open/save dialogs itself.
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf, sync::Mutex};
use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

const MAX_BYTES: usize = 10 * 1024 * 1024; // project files
const MAX_EXPORT: usize = 60 * 1024 * 1024;

#[derive(Default, Serialize, Deserialize, Clone)]
struct Session {
    path: Option<String>,  // the project file currently open
    draft: Option<String>, // unsaved work, restored after a restart
}

/// Locks the mutex; if an earlier panic poisoned it, carry on with the data inside instead of crashing.
fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

struct AppState {
    session: Mutex<Session>,
    file: PathBuf, // where the session is remembered
}

impl AppState {
    fn persist(&self) {
        let s = lock(&self.session).clone();
        if let Some(dir) = self.file.parent() {
            let _ = fs::create_dir_all(dir);
        }
        let _ = write_atomic(&self.file, &serde_json::to_vec(&s).unwrap_or_default());
    }
}

/// Writes via a temporary file in the same folder and renames it into place, so a crash or power loss
/// can never leave a half-written file: the old file stays intact until the new one is complete.
fn write_atomic(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let dir = path.parent().ok_or("Invalid file path.")?;
    let mut tmp = dir.join(format!(".{}.tmp", path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "gantty".into())));
    if tmp.exists() { tmp.set_extension("tmp2"); }
    let result = (|| -> std::io::Result<()> {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        fs::rename(&tmp, path)
    })();
    if let Err(e) = result {
        let _ = fs::remove_file(&tmp);
        return Err(format!("Could not write the file: {e}"));
    }
    Ok(())
}

fn file_name(path: &Option<String>) -> Option<String> {
    path.as_ref().and_then(|p| PathBuf::from(p).file_name().map(|n| n.to_string_lossy().to_string()))
}

#[derive(Serialize)]
struct Opened {
    name: Option<String>,
    content: String,
}

/// A safe default file name built from the project name.
fn safe_name(name: &str, ext: &str) -> String {
    let safe: String = name.chars().filter(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | ' ' | '.')).take(60).collect();
    let safe = safe.trim().trim_matches('.');
    format!("{}.{ext}", if safe.is_empty() { "gantty" } else { safe })
}

fn read_project(path: &PathBuf) -> Result<String, String> {
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;
    if meta.len() as usize > MAX_BYTES {
        return Err("File is too large for a Gantty project.".into());
    }
    fs::read_to_string(path).map_err(|e| e.to_string())
}

#[tauri::command]
fn load_session(state: State<'_, AppState>) -> Option<(Option<String>, String, bool)> {
    let s = lock(&state.session).clone();
    if let Some(d) = s.draft {
        return Some((file_name(&s.path), d, true));
    }
    let p = PathBuf::from(s.path.clone()?);
    read_project(&p).ok().map(|c| (file_name(&s.path), c, false))
}

#[tauri::command]
fn autosave(state: State<'_, AppState>, content: String) -> Result<(), String> {
    if content.len() > MAX_BYTES {
        return Err("Project too large.".into());
    }
    lock(&state.session).draft = Some(content);
    state.persist();
    Ok(())
}

#[tauri::command]
fn new_project(state: State<'_, AppState>) {
    *lock(&state.session) = Session::default();
    state.persist();
}

#[tauri::command]
async fn open_project(app: AppHandle, state: State<'_, AppState>) -> Result<Option<Opened>, String> {
    let Some(picked) = app.dialog().file().add_filter("Gantty project", &["json"]).blocking_pick_file() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let content = read_project(&path)?;
    {
        let mut s = lock(&state.session);
        s.path = Some(path.to_string_lossy().to_string());
        s.draft = None;
    }
    state.persist();
    Ok(Some(Opened { name: file_name(&Some(path.to_string_lossy().to_string())), content }))
}

fn write_project(app: &AppHandle, state: &State<'_, AppState>, content: String, suggested: &str, force_dialog: bool) -> Result<Option<String>, String> {
    if content.len() > MAX_BYTES {
        return Err("Project too large.".into());
    }
    let current = lock(&state.session).path.clone();
    let path = match (current, force_dialog) {
        (Some(p), false) => PathBuf::from(p),
        _ => {
            let Some(picked) = app
                .dialog()
                .file()
                .add_filter("Gantty project", &["json"])
                .set_file_name(safe_name(suggested, "json"))
                .blocking_save_file()
            else {
                return Ok(None);
            };
            let mut p = picked.into_path().map_err(|e| e.to_string())?;
            if p.extension().is_none() {
                p.set_extension("json");
            }
            p
        }
    };
    write_atomic(&path, content.as_bytes())?;
    let p = path.to_string_lossy().to_string();
    {
        let mut s = lock(&state.session);
        s.path = Some(p.clone());
        s.draft = None;
    }
    state.persist();
    Ok(file_name(&Some(p)))
}

#[tauri::command]
async fn save_project(app: AppHandle, state: State<'_, AppState>, content: String, name: String) -> Result<Option<String>, String> {
    write_project(&app, &state, content, &name, false)
}

#[tauri::command]
async fn save_project_as(app: AppHandle, state: State<'_, AppState>, content: String, name: String) -> Result<Option<String>, String> {
    write_project(&app, &state, content, &name, true)
}

/// Export an image or PDF. `data` is base64; the user picks the destination in a save dialog.
#[tauri::command]
async fn export_file(app: AppHandle, kind: String, data: String, name: String) -> Result<Option<String>, String> {
    let (label, ext) = match kind.as_str() {
        "png" => ("PNG image", "png"),
        "pdf" => ("PDF document", "pdf"),
        _ => return Err("Unknown export type.".into()),
    };
    if data.len() > MAX_EXPORT * 4 / 3 + 16 {
        return Err("Export too large.".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
    let default = safe_name(&name, ext);
    let Some(picked) = app.dialog().file().add_filter(label, &[ext]).set_file_name(default).blocking_save_file() else {
        return Ok(None);
    };
    let mut path = picked.into_path().map_err(|e| e.to_string())?;
    if path.extension().is_none() {
        path.set_extension(ext);
    }
    write_atomic(&path, &bytes)?;
    Ok(path.file_name().map(|n| n.to_string_lossy().to_string()))
}

/// Saves several PNG pictures (slides) into a folder chosen in a dialog. Existing files are never overwritten.
#[tauri::command]
async fn export_folder(app: AppHandle, base: String, datas: Vec<String>) -> Result<Option<String>, String> {
    if datas.is_empty() || datas.len() > 60 {
        return Err("Nothing to export.".into());
    }
    let Some(picked) = app.dialog().file().blocking_pick_folder() else {
        return Ok(None);
    };
    let dir = picked.into_path().map_err(|e| e.to_string())?;
    let stem = safe_name(&base, "png");
    let stem = stem.trim_end_matches(".png").to_string();
    let mut total = 0usize;
    let mut decoded = Vec::new();
    for d in &datas {
        if d.len() > MAX_EXPORT * 4 / 3 + 16 {
            return Err("Export too large.".into());
        }
        let bytes = base64::engine::general_purpose::STANDARD.decode(d).map_err(|e| e.to_string())?;
        total += bytes.len();
        if total > MAX_EXPORT * 2 {
            return Err("Export too large.".into());
        }
        decoded.push(bytes);
    }
    for (i, bytes) in decoded.iter().enumerate() {
        let mut n = 0;
        loop {
            let name = if n == 0 { format!("{stem} {:02}.png", i + 1) } else { format!("{stem} {:02} ({n}).png", i + 1) };
            // create_new fails if the file exists, so the check and the creation are one step (no race, never overwrites).
            match fs::OpenOptions::new().write(true).create_new(true).open(dir.join(name)) {
                Ok(mut f) => {
                    use std::io::Write;
                    if let Err(e) = f.write_all(bytes).and_then(|_| f.sync_all()) {
                        return Err(format!("Could not write the file: {e}"));
                    }
                    break;
                }
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => n += 1,
                Err(e) => return Err(format!("Could not write the file: {e}")),
            }
        }
    }
    Ok(dir.file_name().map(|n| n.to_string_lossy().to_string()))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
/// Native menus (macOS menu bar / Windows window menu). Each custom item just tells the web view which action to run.
fn build_menu(app: &mut tauri::App) -> tauri::Result<()> {
    let h = app.handle().clone();
    let item = |id: &str, text: &str, acc: Option<&str>| -> tauri::Result<tauri::menu::MenuItem<tauri::Wry>> {
        let mut b = MenuItemBuilder::with_id(id, text);
        if let Some(a) = acc { b = b.accelerator(a); }
        b.build(&h)
    };
    let file = SubmenuBuilder::new(&h, "File")
        .item(&item("new", "New Project…", Some("CmdOrCtrl+N"))?)
        .item(&item("open", "Open…", Some("CmdOrCtrl+O"))?)
        .item(&item("example", "Open Example", None)?)
        .separator()
        .item(&item("save", "Save", Some("CmdOrCtrl+S"))?)
        .item(&item("save_as", "Save As…", Some("CmdOrCtrl+Shift+S"))?)
        .separator()
        .item(&item("export_png", "Export as PNG…", Some("CmdOrCtrl+E"))?)
        .item(&item("export_pdf", "Export as PDF…", Some("CmdOrCtrl+Shift+E"))?)
        .item(&item("slides", "Copy for PowerPoint…", Some("CmdOrCtrl+Shift+C"))?);
    #[cfg(not(target_os = "macos"))]
    let file = file.separator().quit();
    let file = file.build()?;
    let edit = SubmenuBuilder::new(&h, "Edit")
        .item(&item("undo", "Undo", Some("CmdOrCtrl+Z"))?)
        .item(&item("redo", "Redo", Some("CmdOrCtrl+Shift+Z"))?)
        .separator().cut().copy().paste().select_all()
        .build()?;
    let view = SubmenuBuilder::new(&h, "Board")
        .item(&item("lane", "Add Lane", Some("CmdOrCtrl+Shift+L"))?)
        .item(&item("project", "Project Settings…", Some("CmdOrCtrl+,"))?)
        .separator()
        .item(&item("duplicate", "Duplicate Task", Some("CmdOrCtrl+D"))?)
        .item(&item("sort", "Sort Tasks by Start Date", Some("CmdOrCtrl+Shift+O"))?)
        .separator()
        .item(&item("names", "Show / Hide Task Names", Some("CmdOrCtrl+Shift+B"))?)
        .item(&item("follow", "Move Linked Tasks Together (on / off)", None)?)
        .item(&item("weeks", "Show / Hide Weeks", Some("CmdOrCtrl+Shift+W"))?)
        .item(&item("days", "Show / Hide Days", Some("CmdOrCtrl+Shift+D"))?)
        .build()?;
    let window = SubmenuBuilder::new(&h, "Window").minimize().maximize().build()?;
    let mut mb = MenuBuilder::new(&h);
    #[cfg(target_os = "macos")]
    {
        let appm = SubmenuBuilder::new(&h, "Gantty").about(None).separator().services().separator().hide().hide_others().show_all().separator().quit().build()?;
        mb = mb.item(&appm);
    }
    let menu = mb.item(&file).item(&edit).item(&view).item(&window).build()?;
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| { let _ = app.emit("menu", event.id().as_ref().to_string()); });
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let file = app.path().app_config_dir()?.join("session.json");
            let session = fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
            app.manage(AppState { session: Mutex::new(session), file });
            build_menu(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_session, autosave, new_project, open_project, save_project, save_project_as, export_file, export_folder
        ])
        .run(tauri::generate_context!())
        .expect("error while running Gantty");
}
