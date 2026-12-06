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

/// EVE login: wait for the browser to come back to http://localhost:<port>/callback?code=...
/// Returns the query string ("code=...&state=...").
#[tauri::command]
async fn oauth_listen(port: u16, timeout_secs: u64) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || listen_once(port, timeout_secs))
        .await
        .map_err(|e| e.to_string())?
}

fn listen_once(port: u16, timeout_secs: u64) -> Result<String, String> {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::time::{Duration, Instant};
    let listener = TcpListener::bind(("127.0.0.1", port)).map_err(|e| {
        format!("couldn't open the login port {port} ({e}); close any other EVE login window and try again")
    })?;
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let deadline = Instant::now() + Duration::from_secs(timeout_secs);
    loop {
        if Instant::now() > deadline {
            return Err("the login wasn't finished in time".into());
        }
        match listener.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_nonblocking(false);
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let mut buf = [0u8; 8192];
                let n = stream.read(&mut buf).unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]).to_string();
                let target = req
                    .lines()
                    .next()
                    .and_then(|l| l.split_whitespace().nth(1))
                    .unwrap_or("")
                    .to_string();
                if target.starts_with("/callback") {
                    let body = "<!doctype html><html><head><meta charset=utf-8><title>Logged in</title></head>\
<body style=\"font-family:system-ui,sans-serif;background:#0c1117;color:#dde5ec;padding:48px\">\
<h2>Logged in</h2><p>You can close this tab and go back to EVE Industry Ledger.</p></body></html>";
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    let _ = stream.write_all(resp.as_bytes());
                    let _ = stream.flush();
                    return Ok(target.splitn(2, '?').nth(1).unwrap_or("").to_string());
                }
                let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            }
            Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(e) => return Err(e.to_string()),
        }
    }
}

/// App updates. "stable" follows the newest GitHub release; "test" follows the channel-test release that
/// testers (listed in access.json) get first.
fn update_endpoint(channel: &str) -> &'static str {
    if channel == "test" {
        "https://github.com/Grimous2004/eve-industry-ledger/releases/download/channel-test/latest.json"
    } else {
        "https://github.com/Grimous2004/eve-industry-ledger/releases/latest/download/latest.json"
    }
}

fn updater_for(app: &tauri::AppHandle, channel: &str) -> Result<tauri_plugin_updater::Updater, String> {
    use tauri_plugin_updater::UpdaterExt;
    let url = tauri::Url::parse(update_endpoint(channel)).map_err(|e| e.to_string())?;
    app.updater_builder()
        .endpoints(vec![url])
        .map_err(|e| e.to_string())?
        .build()
        .map_err(|e| e.to_string())
}

/// The newer version's number, if there is one on this channel.
#[tauri::command]
async fn update_check(app: tauri::AppHandle, channel: String) -> Result<Option<String>, String> {
    let updater = updater_for(&app, &channel)?;
    let found = updater.check().await.map_err(|e| e.to_string())?;
    Ok(found.map(|u| u.version))
}

/// Download and install the newer version (the app is restarted from JavaScript afterwards).
#[tauri::command]
async fn update_install(app: tauri::AppHandle, channel: String) -> Result<(), String> {
    let updater = updater_for(&app, &channel)?;
    if let Some(update) = updater.check().await.map_err(|e| e.to_string())? {
        update
            .download_and_install(|_, _| {}, || {})
            .await
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            db_read,
            db_write,
            db_delete,
            db_list,
            data_dir,
            oauth_listen,
            update_check,
            update_install
        ])
        .run(tauri::generate_context!())
        .expect("error while running EVE Industry Ledger");
}
