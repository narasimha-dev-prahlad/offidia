// Offidia desktop shell (Tauri v2): hosts the OTA web bundle on a fixed
// loopback origin (http://localhost:17321) so Firebase auth, localStorage
// offline cache and SSE keep one persistent origin across restarts.
// OTA commands mirror android OffidiaOta.java: install (verify + stage),
// activate (trial pointer flip), confirm (promote + prune), rollback,
// boot guard (unconfirmed trial boots > 2 revert to last-good).
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};
use tauri::{Emitter, Manager};

const PORT: u16 = 17321;
const MAX_TRIAL_BOOTS: u32 = 2;
const SHELL_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct OtaState {
    version: String,
    build: String,
    active_dir: String,
    last_good_dir: String,
    last_good_build: String,
    pending_build: String,
    pending_sha: String,
    trial_build: String,
    trial_dir: String,
    trial_boots: u32,
}

struct Shared {
    base: PathBuf, // app data dir for tc.wo.limdh.offidia.desktop
    ptr: RwLock<PathBuf>, // directory currently served
    install_lock: Mutex<()>,
}

impl Shared {
    fn state_file(&self) -> PathBuf { self.base.join("ota-state.json") }
    fn ota_dir(&self) -> PathBuf { self.base.join("ota") }
    fn load(&self) -> OtaState {
        match std::fs::read_to_string(self.state_file()) {
            Ok(text) => serde_json::from_str(&text).unwrap_or_default(),
            Err(_) => OtaState::default(),
        }
    }
    fn save(&self, state: &OtaState) {
        let _ = std::fs::create_dir_all(&self.base);
        if let Ok(text) = serde_json::to_string(state) {
            let tmp = self.base.join("ota-state.json.tmp");
            if std::fs::write(&tmp, text).is_ok() { let _ = std::fs::rename(tmp, self.state_file()); }
        }
    }
}

fn base_dir() -> PathBuf {
    let id = "tc.wo.limdh.offidia.desktop";
    if let Ok(v) = std::env::var("APPDATA") { if !v.is_empty() { return PathBuf::from(v).join(id); } }
    if let Ok(v) = std::env::var("XDG_DATA_HOME") { if !v.is_empty() { return PathBuf::from(v).join(id); } }
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
    #[cfg(target_os = "macos")]
    { return PathBuf::from(&home).join("Library/Application Support").join(id); }
    #[allow(unreachable_code)]
    PathBuf::from(&home).join(".local/share").join(id)
}

fn exe_webroot() -> PathBuf {
    std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.join("webroot"))).unwrap_or_else(|| PathBuf::from("webroot"))
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(bytes);
    format!("{:x}", h.finalize())
}

fn valid_build(build: &str) -> bool {
    !build.is_empty() && build.len() <= 64 && build.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn index_ok(dir: &str) -> bool { !dir.is_empty() && Path::new(dir).join("index.html").exists() }

fn reload(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") { let _ = w.eval("location.reload()"); }
}

fn show_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") { let _ = w.show(); let _ = w.set_focus(); }
}

#[tauri::command]
fn ota_init(shared: tauri::State<Arc<Shared>>) -> serde_json::Value {
    let s = shared.load();
    serde_json::json!({
        "nativeVersion": SHELL_VERSION,
        "shellVersion": SHELL_VERSION,
        "version": s.version,
        "build": s.build,
        "pendingBuild": s.pending_build,
        "bootCount": s.trial_boots,
    })
}

#[tauri::command]
fn ota_install(shared: tauri::State<Arc<Shared>>, html: String, sha256: String, version: String, build: String) -> Result<serde_json::Value, String> {
    let _guard = shared.install_lock.lock().map_err(|_| "install lock poisoned".to_string())?;
    if !valid_build(&build) { return Err("invalid build".into()); }
    let want = sha256.trim().to_lowercase();
    if want.len() != 64 || sha256_hex(html.as_bytes()) != want { return Err("sha256 mismatch".into()); }
    let dir = shared.ota_dir().join(&build);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let tmp = dir.join("index.html.tmp");
    std::fs::write(&tmp, html.as_bytes()).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, dir.join("index.html")).map_err(|e| e.to_string())?;
    let mut s = shared.load();
    s.pending_build = build.clone();
    s.pending_sha = want;
    s.version = version;
    s.build = build;
    shared.save(&s);
    Ok(serde_json::json!({ "ok": true }))
}

#[tauri::command]
fn ota_activate(shared: tauri::State<Arc<Shared>>, app: tauri::AppHandle, build: String) -> Result<serde_json::Value, String> {
    let _guard = shared.install_lock.lock().map_err(|_| "install lock poisoned".to_string())?;
    let mut s = shared.load();
    let target = if build.is_empty() { s.pending_build.clone() } else { build };
    if !valid_build(&target) { return Err("no pending build".into()); }
    let ota_root = shared.ota_dir();
    let dir = ota_root.join(&target);
    let canon_root = ota_root.canonicalize().map_err(|e| e.to_string())?;
    let canon_dir = dir.canonicalize().map_err(|e| e.to_string())?;
    if canon_dir.parent() != Some(canon_root.as_path()) { return Err("build dir escapes ota root".into()); }
    let file = canon_dir.join("index.html");
    let bytes = std::fs::read(&file).map_err(|e| e.to_string())?;
    if target == s.pending_build && !s.pending_sha.is_empty() && sha256_hex(&bytes) != s.pending_sha { return Err("sha256 mismatch".into()); }
    s.last_good_dir = s.active_dir.clone();
    s.last_good_build = s.build.clone();
    s.trial_build = target.clone();
    s.trial_dir = canon_dir.to_string_lossy().into_owned();
    s.trial_boots = 0;
    s.active_dir = canon_dir.to_string_lossy().into_owned();
    s.build = target.clone();
    if s.pending_build == target { s.pending_build.clear(); s.pending_sha.clear(); }
    shared.save(&s);
    if let Ok(mut p) = shared.ptr.write() { *p = canon_dir.clone(); }
    reload(&app);
    Ok(serde_json::json!({ "applied": true }))
}

#[tauri::command]
fn ota_confirm(shared: tauri::State<Arc<Shared>>) -> serde_json::Value {
    let mut s = shared.load();
    if !s.trial_build.is_empty() && s.active_dir == s.trial_dir {
        s.trial_build.clear(); s.trial_dir.clear(); s.trial_boots = 0;
        shared.save(&s);
        // Prune staged shells except active and last-good.
        let keep: Vec<String> = [s.build.clone(), s.last_good_build.clone()].into_iter().filter(|b| !b.is_empty()).collect();
        if let Ok(entries) = std::fs::read_dir(shared.ota_dir()) {
            for e in entries.flatten() {
                let name = e.file_name().to_string_lossy().into_owned();
                if e.path().is_dir() && !keep.contains(&name) { let _ = std::fs::remove_dir_all(e.path()); }
            }
        }
    }
    serde_json::json!({ "ok": true })
}

#[tauri::command]
fn ota_rollback(shared: tauri::State<Arc<Shared>>, app: tauri::AppHandle) -> serde_json::Value {
    let mut s = shared.load();
    let target = if index_ok(&s.last_good_dir) { s.last_good_dir.clone() } else { exe_webroot().to_string_lossy().into_owned() };
    s.active_dir = target.clone();
    s.build = s.last_good_build.clone();
    s.last_good_build.clear(); s.last_good_dir.clear();
    s.trial_build.clear(); s.trial_dir.clear(); s.trial_boots = 0;
    s.pending_build.clear(); s.pending_sha.clear();
    shared.save(&s);
    if let Ok(mut p) = shared.ptr.write() { *p = PathBuf::from(&target); }
    reload(&app);
    serde_json::json!({ "applied": true })
}

#[tauri::command]
fn remind_notify(app: tauri::AppHandle, title: String, body: String, key: String) -> Result<serde_json::Value, String> {
    use tauri_plugin_notification::NotificationExt;
    app.notification().builder().title(title).body(body).extra("key", key).show().map_err(|e| e.to_string())?;
    Ok(serde_json::json!({ "ok": true }))
}

fn boot_guard(shared: &Arc<Shared>) {
    let mut s = shared.load();
    if s.trial_build.is_empty() { return; }
    s.trial_boots += 1;
    let bad = s.trial_boots > MAX_TRIAL_BOOTS || !index_ok(&s.active_dir);
    if bad {
        let target = if index_ok(&s.last_good_dir) { s.last_good_dir.clone() } else { exe_webroot().to_string_lossy().into_owned() };
        s.active_dir = target.clone();
        s.build = s.last_good_build.clone();
        s.last_good_build.clear(); s.last_good_dir.clear();
        s.trial_build.clear(); s.trial_dir.clear(); s.trial_boots = 0;
        if let Ok(mut p) = shared.ptr.write() { *p = PathBuf::from(&target); }
    }
    shared.save(&s);
}

fn mime_for(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" | "htm" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "png" => "image/png",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}

fn serve(shared: Arc<Shared>, listener: TcpListener) {
    for stream in listener.incoming() {
        let Ok(mut stream) = stream else { continue };
        let shared = shared.clone();
        std::thread::spawn(move || {
            let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(5)));
            let mut reader = BufReader::new(match stream.try_clone() { Ok(s) => s, Err(_) => return });
            let mut line = String::new();
            if reader.by_ref().take(8192).read_line(&mut line).is_err() { return; }
            // Drain headers (bounded) so the socket closes cleanly; capture Host for the rebinding check.
            let mut host_ok = true;
            for _ in 0..64 { let mut h = String::new(); match reader.by_ref().take(8192).read_line(&mut h) { Ok(0) | Err(_) => break, Ok(_) => { let hl = h.trim().to_lowercase(); if hl.starts_with("host:") { let v = hl[5..].trim(); if v != format!("localhost:{PORT}") && v != format!("127.0.0.1:{PORT}") { host_ok = false; } } if h == "\r\n" || h == "\n" { break } } } }
            let mut parts = line.split_whitespace();
            let method = parts.next().unwrap_or("");
            let raw_path = parts.next().unwrap_or("/");
            let path_only = raw_path.split('?').next().unwrap_or("/");
            let write_resp = |stream: &mut std::net::TcpStream, status: &str, ctype: &str, body: &[u8], head_only: bool| {
                let header = format!("HTTP/1.1 {status}\r\ncontent-type: {ctype}\r\ncontent-length: {}\r\ncache-control: no-store\r\nconnection: close\r\n\r\n", body.len());
                let _ = stream.write_all(header.as_bytes());
                if !head_only { let _ = stream.write_all(body); }
                let _ = stream.flush();
            };
            if !host_ok { write_resp(&mut stream, "421 Misdirected Request", "text/plain", b"bad host", false); return; }
            if method != "GET" && method != "HEAD" { write_resp(&mut stream, "405 Method Not Allowed", "text/plain", b"method not allowed", false); return; }
            let root = match shared.ptr.read() { Ok(p) => p.clone(), Err(_) => exe_webroot() };
            let rel = if path_only == "/" || path_only.is_empty() { "index.html".to_string() } else { path_only.trim_start_matches('/').to_string() };
            if rel.split('/').any(|c| c == ".." || c == ".") { write_resp(&mut stream, "404 Not Found", "text/plain", b"not found", method == "HEAD"); return; }
            // Reject any traversal component (including encoded forms handled literally).
            if rel.contains("..") { write_resp(&mut stream, "404 Not Found", "text/plain", b"not found", method == "HEAD"); return; }
            let file = root.join(&rel);
            match std::fs::read(&file) {
                Ok(bytes) => {
                    let _ = Component::Normal; // keep imports minimal-documented
                    write_resp(&mut stream, "200 OK", mime_for(&file), &bytes, method == "HEAD");
                }
                Err(_) => write_resp(&mut stream, "404 Not Found", "text/plain", b"not found", method == "HEAD"),
            }
            let _ = Read::read(&mut reader, &mut []); // silence unused warning shape
        });
    }
}

pub fn run() {
    let shared = Arc::new(Shared { base: base_dir(), ptr: RwLock::new(exe_webroot()), install_lock: Mutex::new(()) });
    {
        let s = shared.load();
        if index_ok(&s.active_dir) { if let Ok(mut p) = shared.ptr.write() { *p = PathBuf::from(&s.active_dir); } }
    }
    let server_shared = shared.clone();
    // Bind before any window exists: if another local process owns the fixed port, exit instead of loading a foreign page into the privileged webview.
    let listener = match TcpListener::bind(("127.0.0.1", PORT)) { Ok(l) => l, Err(e) => { eprintln!("offidia-desktop: cannot bind 127.0.0.1:{PORT}: {e}"); std::process::exit(1); } };
    std::thread::spawn(move || serve(server_shared, listener));
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--autostart"])))
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_fs::init())
        .plugin({
            use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut, ShortcutState};
            let sc = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyO);
            tauri_plugin_global_shortcut::Builder::new()
                .with_shortcut(sc).unwrap()
                .with_handler(move |app, _sc, event| {
                    if event.state == ShortcutState::Pressed {
                        if let Some(w) = app.get_webview_window("main") {
                            if w.is_visible().unwrap_or(false) { let _ = w.hide(); } else { show_main(app); }
                        }
                    }
                })
                .build()
        })
        .manage(shared.clone())
        .invoke_handler(tauri::generate_handler![ota_init, ota_install, ota_activate, ota_confirm, ota_rollback, remind_notify])
        .setup(move |app| {
            let handle = app.handle().clone();
            // Resource webroot fallback (installed layout) when no staged bundle is active.
            if let Ok(res) = app.path().resource_dir() {
                let webroot = res.join("webroot");
                let s = shared.load();
                if !index_ok(&s.active_dir) && webroot.join("index.html").exists() {
                    if let Ok(mut p) = shared.ptr.write() { *p = webroot; }
                }
            }
            boot_guard(&shared);
            #[cfg(any(windows, target_os = "linux"))]
            { use tauri_plugin_deep_link::DeepLinkExt; let _ = app.deep_link().register_all(); }
            let _ = handle.emit("remind:noop", ());
            let window = tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::External(format!("http://localhost:{PORT}/").parse().unwrap()))
                .title("Offidia")
                .inner_size(1280.0, 800.0)
                .build()?;
            let w2 = window.clone();
            window.on_window_event(move |event| {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event { api.prevent_close(); let _ = w2.hide(); }
            });
            // Tray: Show / Quit. Closing the window hides to tray.
            {
                use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder};
                let show_item = tauri::menu::MenuItem::with_id(app, "show", "Show Offidia", true, None::<&str>)?;
                let quit_item = tauri::menu::MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
                let menu = tauri::menu::Menu::with_items(app, &[&show_item, &quit_item])?;
                let icon = app.default_window_icon().cloned();
                let mut tray = TrayIconBuilder::new().menu(&menu).on_menu_event(|app, event| match event.id.as_ref() {
                    "quit" => app.exit(0),
                    _ => show_main(app),
                }).on_tray_icon_event(|_tray, event| {
                    if let tauri::tray::TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event { /* handled below via app handle capture */ }
                });
                if let Some(icon) = icon { tray = tray.icon(icon); }
                tray.build(app)?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Offidia desktop shell");
}
