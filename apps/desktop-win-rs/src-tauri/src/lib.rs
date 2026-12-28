pub mod browser_compat;
pub mod browser_webview;
pub mod commands;
pub mod deep_link;
pub mod diagnostics;
pub mod server;
pub mod shell_ui;
pub mod state;
pub mod terminal;
pub mod theme_config;
pub mod theme_packs;
pub mod win32;

use browser_compat::BrowserCompatManager;
use browser_webview::BrowserWebviewHost;
use commands::RuntimeServices;
use deep_link::{extract_deep_link_from_args, parse_deep_link, DeepLinkAction};
use server::{build_renderer_url, ServerSupervisor};
use shell_ui::{handle_menu_event, setup_tray, show_main_window};
use state::{ColorScheme, CoreState, WindowBounds};
use std::sync::Arc;
use tauri::{Emitter, Manager, WindowEvent};
use tauri_plugin_deep_link::DeepLinkExt;
use terminal::TerminalManager;
use theme_packs::ThemePackManager;
use win32::dwm::apply_window_appearance;
use win32::power::PowerController;

fn dispatch_deep_link(app: &tauri::AppHandle, raw_url: &str) {
    let Some(action) = parse_deep_link(raw_url, false) else {
        tracing::warn!("ignoring unrecognized deep link: {raw_url}");
        return;
    };
    show_main_window(app);
    match action {
        DeepLinkAction::AuthSuccess => {
            let _ = app.emit("kimi:deep-link-auth", ());
        }
        other => {
            let _ = app.emit("kimi:launch-action", other);
        }
    }
}

pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .try_init();

    let app_version = env!("CARGO_PKG_VERSION").to_string();
    let core = CoreState::new(None, app_version);
    let server = Arc::new(ServerSupervisor::new());
    let terminal = Arc::new(TerminalManager::new());
    let power = Arc::new(PowerController::new());
    let browser = Arc::new(BrowserCompatManager::new(
        core.paths.browser_state_file.clone(),
    ));
    let browser_views = Arc::new(BrowserWebviewHost::new(
        Arc::clone(&browser),
        core.paths.data_dir.join("browser-profile"),
    ));
    let theme_packs = Arc::new(ThemePackManager::new(core.paths.themes_dir.clone()));

    let services = RuntimeServices {
        core: Arc::clone(&core),
        server: Arc::clone(&server),
        terminal: Arc::clone(&terminal),
        power: Arc::clone(&power),
        browser: Arc::clone(&browser),
        browser_views: Arc::clone(&browser_views),
        theme_packs: Arc::clone(&theme_packs),
    };

    let core_setup = Arc::clone(&core);
    let server_setup = Arc::clone(&server);
    let theme_packs_setup = Arc::clone(&theme_packs);
    let core_menu = Arc::clone(&core);
    let core_events = Arc::clone(&core);
    let terminal_exit = Arc::clone(&terminal);
    let server_exit = Arc::clone(&server);
    let browser_views_exit = Arc::clone(&browser_views);

    let app = tauri::Builder::default()
        .manage(services)
        .on_menu_event(move |app, event| {
            handle_menu_event(app, event.id().as_ref(), &core_menu);
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            show_main_window(app);
            let refs: Vec<&str> = argv.iter().map(String::as_str).collect();
            if let Some(link) = extract_deep_link_from_args(refs) {
                dispatch_deep_link(app, link);
            }
        }))
        .setup(move |app| {
            let handle = app.handle().clone();
            setup_tray(&handle, Arc::clone(&core_setup))?;

            #[cfg(windows)]
            {
                let _ = app.deep_link().register_all();
            }
            let handle_deep_link = handle.clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    dispatch_deep_link(&handle_deep_link, url.as_str());
                }
            });

            if let Some(win) = app.get_webview_window("main") {
                let ui = core_setup
                    .ui
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .clone();
                if let Some(bounds) = ui.window_bounds {
                    let _ = win.set_size(tauri::PhysicalSize::new(bounds.width, bounds.height));
                    let _ = win.set_position(tauri::PhysicalPosition::new(bounds.x, bounds.y));
                    if bounds.maximized {
                        let _ = win.maximize();
                    }
                }

                let theme = core_setup.get_theme();
                let is_dark = match theme.variant {
                    theme_config::PrismVariant::Nocturne => true,
                    theme_config::PrismVariant::Moonlight => false,
                    _ => match ui.theme {
                        ColorScheme::Dark => true,
                        ColorScheme::Light => false,
                        ColorScheme::System => win
                            .theme()
                            .map(|t| matches!(t, tauri::Theme::Dark))
                            .unwrap_or(true),
                    },
                };

                #[cfg(windows)]
                if let Ok(hwnd) = win.hwnd() {
                    let border_rgb = if matches!(
                        theme.variant,
                        theme_config::PrismVariant::Classic
                    ) {
                        theme.dwm_border_rgb(is_dark)
                    } else {
                        theme_packs_setup
                            .dwm_border_for_pack(&theme.active_pack_id, is_dark)
                            .unwrap_or_else(|| theme.dwm_border_rgb(is_dark))
                    };
                    apply_window_appearance(hwnd.0 as isize, is_dark, theme.backdrop, border_rgb);
                }

                // Hot-reload watcher for external theme packs under %LOCALAPPDATA%\KimiCodeWinRs\themes
                {
                    let handle_watch = handle.clone();
                    let core_watch = Arc::clone(&core_setup);
                    let packs_watch = Arc::clone(&theme_packs_setup);
                    tauri::async_runtime::spawn(async move {
                        let mut last_dir_token = packs_watch.dir_snapshot_token();
                        let mut last_active_id = core_watch.get_theme().active_pack_id;
                        let mut last_bundle_rev =
                            packs_watch.load_bundle(&last_active_id).revision;
                        let mut interval =
                            tokio::time::interval(std::time::Duration::from_millis(900));
                        loop {
                            interval.tick().await;
                            let current_active_id = core_watch.get_theme().active_pack_id;
                            if current_active_id != last_active_id {
                                last_active_id = current_active_id;
                                last_bundle_rev =
                                    packs_watch.load_bundle(&last_active_id).revision;
                            }
                            let next_dir_token = packs_watch.dir_snapshot_token();
                            if next_dir_token != last_dir_token {
                                last_dir_token = next_dir_token;
                                let packs = packs_watch.list_packs();
                                let _ = handle_watch.emit("prism:theme-packs-changed", &packs);
                                let bundle = packs_watch.load_bundle(&last_active_id);
                                if bundle.revision != last_bundle_rev {
                                    last_bundle_rev = bundle.revision.clone();
                                    commands::apply_dwm_from_state(
                                        &handle_watch,
                                        &core_watch,
                                        &packs_watch,
                                    );
                                    let _ =
                                        handle_watch.emit("prism:theme-pack-reloaded", &bundle);
                                }
                            }
                        }
                    });
                }

                let handle_boot = handle.clone();
                let core_boot = Arc::clone(&core_setup);
                let server_boot = Arc::clone(&server_setup);
                tauri::async_runtime::spawn(async move {
                    let resource_dir = handle_boot.path().resource_dir().ok();
                    let mut env_overrides = {
                        let guard = core_boot.ui.lock().unwrap_or_else(|e| e.into_inner());
                        if guard.runtime_env_enabled {
                            guard.runtime_env_overrides.clone()
                        } else {
                            std::collections::HashMap::new()
                        }
                    };
                    let telemetry_disabled = core_boot
                        .ui
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .disable_upstream_telemetry;
                    if telemetry_disabled {
                        env_overrides.insert(
                            "KIMI_WINRS_INITIAL_DISABLE_TELEMETRY".to_string(),
                            "1".to_string(),
                        );
                    }
                    let cors = vec![
                        "http://tauri.localhost".to_string(),
                        "https://tauri.localhost".to_string(),
                        "tauri://localhost".to_string(),
                        "http://127.0.0.1:5178".to_string(),
                        "http://localhost:5178".to_string(),
                    ];

                    match server_boot
                        .ensure_started(resource_dir.as_deref(), None, &cors, &env_overrides)
                        .await
                    {
                        Ok(endpoint) => {
                            *core_boot
                                .server_origin
                                .lock()
                                .unwrap_or_else(|e| e.into_inner()) = Some(endpoint.origin.clone());
                            *core_boot
                                .server_token
                                .lock()
                                .unwrap_or_else(|e| e.into_inner()) = Some(endpoint.token.clone());
                            *core_boot
                                .embedded_server
                                .lock()
                                .unwrap_or_else(|e| e.into_inner()) = endpoint.embedded;

                            core_boot.logger.append_line(
                                "main",
                                "info",
                                "sidecar ready",
                                Some(&serde_json::json!({
                                    "origin": endpoint.origin,
                                    "embedded": endpoint.embedded,
                                })),
                            );

                            if let Some(main_win) = handle_boot.get_webview_window("main") {
                                let fallback_base = std::env::var("KIMI_WINRS_DEV_URL")
                                    .ok()
                                    .filter(|s| {
                                        s.starts_with("http://") || s.starts_with("https://")
                                    })
                                    .unwrap_or_else(|| {
                                        "http://tauri.localhost/index.html".to_string()
                                    });
                                let current_base = if cfg!(feature = "custom-protocol") {
                                    fallback_base
                                } else {
                                    main_win
                                        .url()
                                        .ok()
                                        .filter(|u| matches!(u.scheme(), "http" | "https"))
                                        .map(|mut base| {
                                            base.set_query(None);
                                            base.set_fragment(None);
                                            base.to_string()
                                        })
                                        .unwrap_or(fallback_base)
                                };
                                let ui_snap = core_boot
                                    .ui
                                    .lock()
                                    .unwrap_or_else(|e| e.into_inner())
                                    .clone();
                                if let Ok(target) = build_renderer_url(
                                    &current_base,
                                    &endpoint,
                                    ui_snap.onboarded,
                                    ui_snap.vibrancy,
                                ) {
                                    if let Ok(parsed) = url::Url::parse(&target) {
                                        let _ = main_win.navigate(parsed);
                                    }
                                }
                                let _ = main_win.show();
                                let _ = main_win.set_focus();
                            }
                            let _ = handle_boot.emit("kimi:server-ready", &endpoint);
                        }
                        Err(err) => {
                            core_boot.logger.append_line(
                                "main",
                                "error",
                                "sidecar startup failed",
                                Some(&serde_json::json!(err)),
                            );
                            tracing::error!("kap-server sidecar failed to start: {err}");
                            if let Some(main_win) = handle_boot.get_webview_window("main") {
                                let _ = main_win.show();
                            }
                        }
                    }
                });
            }

            let startup_args: Vec<String> = std::env::args().collect();
            let refs: Vec<&str> = startup_args.iter().map(String::as_str).collect();
            if let Some(link) = extract_deep_link_from_args(refs) {
                dispatch_deep_link(&handle, link);
            }

            Ok(())
        })
        .on_window_event(move |window, event| {
            if window.label() != "main" {
                return;
            }
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    let quitting = *core_events
                        .quitting
                        .lock()
                        .unwrap_or_else(|e| e.into_inner());
                    if !quitting {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
                WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
                    if let (Ok(pos), Ok(size), Ok(maximized)) = (
                        window.outer_position(),
                        window.outer_size(),
                        window.is_maximized(),
                    ) {
                        if size.width >= 600 && size.height >= 400 {
                            core_events.update_ui(|u| {
                                u.window_bounds = Some(WindowBounds {
                                    x: pos.x,
                                    y: pos.y,
                                    width: size.width,
                                    height: size.height,
                                    maximized,
                                });
                            });
                        }
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_runtime_config,
            commands::get_prism_theme,
            commands::update_prism_theme,
            commands::list_theme_packs,
            commands::load_theme_pack_bundle,
            commands::import_theme_pack,
            commands::export_theme_pack,
            commands::delete_theme_pack,
            commands::open_theme_packs_dir,
            commands::window_control,
            commands::set_theme,
            commands::popup_windows_menu,
            commands::set_dock_icon_choice,
            commands::set_onboarded,
            commands::is_fullscreen,
            commands::set_tray_attention,
            commands::set_locale,
            commands::set_menu_shortcuts,
            commands::set_menu_suspended,
            commands::set_terminal_menu_focus,
            commands::set_global_shortcut,
            commands::set_global_shortcut_suspended,
            commands::show_window,
            commands::hide_window,
            commands::show_selection_context_menu,
            commands::set_jump_list,
            commands::respond_quit_confirm,
            commands::set_vibrancy,
            commands::get_vibrancy,
            commands::set_linux_native_titlebar,
            commands::get_update_status,
            commands::check_for_updates,
            commands::download_update,
            commands::install_update,
            commands::get_update_auto_download,
            commands::set_update_auto_download,
            commands::get_remote_control_restore_state,
            commands::set_remote_control_restore_state,
            commands::get_canary_info,
            commands::canary_import_stable_settings,
            commands::get_pr_preview_state,
            commands::get_runtime_environment_state,
            commands::save_runtime_environment,
            commands::open_external,
            commands::write_clipboard_text,
            commands::collect_feedback_diagnostics,
            commands::update_server_credential,
            commands::show_open_dialog,
            commands::show_save_dialog,
            commands::save_file,
            commands::list_open_in_apps_cmd,
            commands::open_in_app_cmd,
            commands::open_remote_in_app,
            commands::set_prevent_system_sleep,
            commands::get_prevent_system_sleep,
            commands::get_prevent_sleep_state,
            commands::set_prevent_lid_sleep,
            commands::renderer_log,
            commands::report_startup_milestone,
            commands::track_event,
            commands::get_disable_upstream_telemetry,
            commands::set_disable_upstream_telemetry,
            commands::create_native_terminal,
            commands::native_terminal_input,
            commands::native_terminal_resize,
            commands::close_native_terminal,
            commands::inspect_native_terminals,
            commands::list_wsl_distros,
            commands::list_screenshot_windows,
            commands::capture_screenshot,
            commands::fetch_provider_models,
            commands::browser_get_sessions,
            commands::browser_save_sessions,
            commands::browser_get_state,
            commands::browser_navigate,
            commands::browser_back,
            commands::browser_forward,
            commands::browser_reload,
            commands::browser_zoom,
            commands::browser_find,
            commands::browser_stop_find,
            commands::browser_print,
            commands::browser_set_bounds,
            commands::browser_set_visible,
            commands::browser_set_occluded,
            commands::browser_set_global_occluded,
            commands::browser_focus_chrome,
            commands::browser_set_focus_emulation,
            commands::browser_toggle_device_mode,
            commands::browser_set_device_mode,
            commands::browser_tab_command,
            commands::browser_clear_data,
            commands::browser_suspend,
            commands::browser_clone,
            commands::browser_close,
            commands::browser_get_data,
            commands::browser_update_preferences,
            commands::browser_choose_agent_download_directory,
            commands::browser_check_downloads_access,
            commands::browser_clear_history,
            commands::browser_get_sites,
            commands::browser_get_site,
            commands::browser_set_site_permission,
            commands::browser_set_site_autoplay,
            commands::browser_set_site_sound,
            commands::browser_clear_site_data,
            commands::browser_get_downloads,
            commands::browser_clear_downloads,
            commands::browser_remove_download,
            commands::browser_toast_sync,
            commands::open_plugin_debug_window,
            commands::toggle_plugin_debug_devtools,
        ])
        .build(tauri::generate_context!())
        .expect("failed to build Kimi Code Windows Rust application");

    app.run(move |handle, event| {
        if let tauri::RunEvent::Exit = event {
            browser_views_exit.close_all(handle);
            terminal_exit.close_all();
            server_exit.shutdown_sync();
        }
    });
}
