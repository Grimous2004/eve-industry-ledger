//! EVE Industry Ledger: desktop shell.
//! The ledger page keeps its data as JSON documents ("library/main", "data/users/me/hangar", ...).
//! These commands store each document as a file under the app's data folder.

use std::fs;
use std::path::PathBuf;
use tauri::Manager;

fn db_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("db");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Turn "data/users/me/hangar" into a safe relative path (no "..", only plain characters).
fn rel_path(path: &str) -> Result<PathBuf, String> {
    let mut out = PathBuf::new();
    for seg in path.split('/') {
        let ok = !seg.is_empty()
            && seg != "."
            && seg != ".."
            && seg
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "_-.~:@+".contains(c));
        if !ok {
            return Err(format!("bad document path: {path}"));
        }
        out.push(seg.replace(':', "_"));
    }
    Ok(out)
}

fn doc_file(app: &tauri::AppHandle, path: &str) -> Result<PathBuf, String> {
    let mut p = db_root(app)?.join(rel_path(path)?);
    let name = format!("{}.json", p.file_name().unwrap().to_string_lossy());
    p.set_file_name(name);
    Ok(p)
}

#[tauri::command]
fn db_read(app: tauri::AppHandle, path: String) -> Result<Option<String>, String> {
    let f = doc_file(&app, &path)?;
    match fs::read_to_string(&f) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn db_write(app: tauri::AppHandle, path: String, json: String) -> Result<(), String> {
    serde_json::from_str::<serde_json::Value>(&json).map_err(|e| format!("not JSON: {e}"))?;
    let f = doc_file(&app, &path)?;
    if let Some(dir) = f.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    // write to a temp file first so a crash never leaves a half-written document
    let tmp = f.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &f).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn db_delete(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let f = doc_file(&app, &path)?;
    match fs::remove_file(&f) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// Every document directly inside a collection, as (id, json) pairs.
#[tauri::command]
fn db_list(app: tauri::AppHandle, collection: String) -> Result<Vec<(String, String)>, String> {
    let dir = db_root(&app)?.join(rel_path(&collection)?);
    let mut out = Vec::new();
    let rd = match fs::read_dir(&dir) {
        Ok(rd) => rd,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(out),
        Err(e) => return Err(e.to_string()),
    };
    for ent in rd.flatten() {
        let p = ent.path();
        if p.extension().map(|x| x == "json").unwrap_or(false) && p.is_file() {
            let id = p.file_stem().unwrap().to_string_lossy().to_string();
            if let Ok(s) = fs::read_to_string(&p) {
                out.push((id, s));
            }
        }
    }
    Ok(out)
}

/// Where the data lives, so the user can back it up.
#[tauri::command]
fn data_dir(app: tauri::AppHandle) -> Result<String, String> {
    Ok(db_root(&app)?.to_string_lossy().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            db_read, db_write, db_delete, db_list, data_dir
        ])
        .run(tauri::generate_context!())
        .expect("error while running EVE Industry Ledger");
}
