use crate::state::{AppLocale, CoreState, TrayAttention};
use std::sync::Arc;
use tauri::menu::{Menu, MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Position};

pub const TRAY_ID: &str = "kimi-main-tray";

struct Labels {
    show_window: &'static str,
    new_chat: &'static str,
    attention_header: &'static str,
    recent_header: &'static str,
    reload: &'static str,
    open_logs: &'static str,
    quit: &'static str,
    new_terminal_tab: &'static str,
    new_browser_tab: &'static str,
    open_folder: &'static str,
    open_settings: &'static str,
    close_session: &'static str,
    undo: &'static str,
    redo: &'static str,
    cut: &'static str,
    copy: &'static str,
    paste: &'static str,
    select_all: &'static str,
    reload_page: &'static str,
    toggle_terminal: &'static str,
    toggle_fullscreen: &'static str,
    toggle_devtools: &'static str,
    retry_connection: &'static str,
    documentation: &'static str,
    feedback: &'static str,
    open_theme_atelier: &'static str,
}

fn labels_for(locale: AppLocale) -> Labels {
    match locale {
        AppLocale::Zh => Labels {
            show_window: "显示 Kimi Code",
            new_chat: "新建会话",
            attention_header: "待处理会话",
            recent_header: "最近会话",
            reload: "重新加载窗口",
            open_logs: "打开日志目录",
            quit: "退出 Kimi Code",
            new_terminal_tab: "新建终端",
            new_browser_tab: "新建网页标签页",
            open_folder: "打开文件夹…",
            open_settings: "设置…",
            close_session: "关闭当前会话",
            undo: "撤销",
            redo: "重做",
            cut: "剪切",
            copy: "复制",
            paste: "粘贴",
            select_all: "全选",
            reload_page: "刷新",
            toggle_terminal: "切换终端面板",
            toggle_fullscreen: "切换全屏",
            toggle_devtools: "开发者工具",
            retry_connection: "重试连接",
            documentation: "使用文档",
            feedback: "反馈与诊断",
            open_theme_atelier: "棱镜奏鸣曲主题工坊…",
        },
        AppLocale::En => Labels {
            show_window: "Show Kimi Code",
            new_chat: "New Chat",
            attention_header: "Needs Attention",
            recent_header: "Recent Sessions",
            reload: "Reload Window",
            open_logs: "Open Logs Folder",
            quit: "Quit Kimi Code",
            new_terminal_tab: "New Terminal",
            new_browser_tab: "New Browser Tab",
            open_folder: "Open Folder…",
            open_settings: "Settings…",
            close_session: "Close Session",
            undo: "Undo",
            redo: "Redo",
            cut: "Cut",
            copy: "Copy",
            paste: "Paste",
            select_all: "Select All",
            reload_page: "Reload",
            toggle_terminal: "Toggle Terminal",
            toggle_fullscreen: "Toggle Full Screen",
            toggle_devtools: "Developer Tools",
            retry_connection: "Retry Connection",
            documentation: "Documentation",
            feedback: "Feedback",
            open_theme_atelier: "Prism Sonata Atelier…",
        },
    }
}

pub fn build_tray_menu(
    app: &AppHandle,
    locale: AppLocale,
    attention: &TrayAttention,
) -> tauri::Result<Menu<tauri::Wry>> {
    let l = labels_for(locale);
    let mut builder = MenuBuilder::new(app);

    let show_item = MenuItemBuilder::with_id("tray:show", l.show_window).build(app)?;
    let new_chat_item = MenuItemBuilder::with_id("tray:new-chat", l.new_chat).build(app)?;
    builder = builder.item(&show_item).item(&new_chat_item).separator();

    if !attention.items.is_empty() {
        let mut att_sub = SubmenuBuilder::new(app, l.attention_header);
        for item in attention.items.iter().take(8) {
            let suffix = if item.approvals > 0 {
                format!(" [{}]", item.approvals)
            } else if item.questions > 0 {
                format!(" [?{}]", item.questions)
            } else if item.unread {
                " •".to_string()
            } else {
                String::new()
            };
            let id = format!("tray:session:{}", item.session_id);
            let mi =
                MenuItemBuilder::with_id(id, format!("{}{}", item.title, suffix)).build(app)?;
            att_sub = att_sub.item(&mi);
        }
        builder = builder.item(&att_sub.build()?);
    }

    if !attention.recent_items.is_empty() {
        let mut rec_sub = SubmenuBuilder::new(app, l.recent_header);
        for item in attention.recent_items.iter().take(5) {
            let id = format!("tray:session:{}", item.session_id);
            let label = if item.workspace_name.is_empty() {
                item.title.clone()
            } else {
                format!("{} — {}", item.title, item.workspace_name)
            };
            let mi = MenuItemBuilder::with_id(id, label).build(app)?;
            rec_sub = rec_sub.item(&mi);
        }
        builder = builder.item(&rec_sub.build()?);
    }

    if !attention.items.is_empty() || !attention.recent_items.is_empty() {
        builder = builder.separator();
    }

    let atelier =
        MenuItemBuilder::with_id("menu:open-theme-atelier", l.open_theme_atelier).build(app)?;
    let reload = MenuItemBuilder::with_id("tray:reload", l.reload).build(app)?;
    let open_logs = MenuItemBuilder::with_id("tray:open-logs", l.open_logs).build(app)?;
    let quit = MenuItemBuilder::with_id("tray:quit", l.quit).build(app)?;

    builder
        .item(&atelier)
        .item(&reload)
        .item(&open_logs)
        .separator()
        .item(&quit)
        .build()
}

pub fn build_windows_popup_menu(
    app: &AppHandle,
    menu_id: &str,
    locale: AppLocale,
) -> tauri::Result<Menu<tauri::Wry>> {
    let l = labels_for(locale);
    let mut builder = MenuBuilder::new(app);
    match menu_id {
        "file" => {
            let new_chat = MenuItemBuilder::with_id("menu:new-chat", l.new_chat).build(app)?;
            let new_term =
                MenuItemBuilder::with_id("menu:new-terminal-tab", l.new_terminal_tab).build(app)?;
            let new_browser =
                MenuItemBuilder::with_id("menu:browser-new-tab", l.new_browser_tab).build(app)?;
            let open_folder =
                MenuItemBuilder::with_id("menu:open-folder", l.open_folder).build(app)?;
            let settings =
                MenuItemBuilder::with_id("menu:open-settings", l.open_settings).build(app)?;
            let atelier = MenuItemBuilder::with_id("menu:open-theme-atelier", l.open_theme_atelier)
                .build(app)?;
            let close_session =
                MenuItemBuilder::with_id("menu:close-session-view", l.close_session).build(app)?;
            let quit = MenuItemBuilder::with_id("tray:quit", l.quit).build(app)?;
            builder = builder
                .item(&new_chat)
                .item(&new_term)
                .item(&new_browser)
                .separator()
                .item(&open_folder)
                .separator()
                .item(&settings)
                .item(&atelier)
                .separator()
                .item(&close_session)
                .item(&quit);
        }
        "edit" => {
            let undo = MenuItemBuilder::with_id("menu:undo", l.undo).build(app)?;
            let redo = MenuItemBuilder::with_id("menu:redo", l.redo).build(app)?;
            let cut = PredefinedMenuItem::cut(app, Some(l.cut))?;
            let copy = PredefinedMenuItem::copy(app, Some(l.copy))?;
            let paste = PredefinedMenuItem::paste(app, Some(l.paste))?;
            let select_all =
                MenuItemBuilder::with_id("menu:select-all", l.select_all).build(app)?;
            builder = builder
                .item(&undo)
                .item(&redo)
                .separator()
                .item(&cut)
                .item(&copy)
                .item(&paste)
                .separator()
                .item(&select_all);
        }
        "view" => {
            let reload =
                MenuItemBuilder::with_id("menu:browser-reload", l.reload_page).build(app)?;
            let term =
                MenuItemBuilder::with_id("menu:toggle-terminal", l.toggle_terminal).build(app)?;
            let atelier = MenuItemBuilder::with_id("menu:open-theme-atelier", l.open_theme_atelier)
                .build(app)?;
            let fs = MenuItemBuilder::with_id("menu:toggle-fullscreen", l.toggle_fullscreen)
                .build(app)?;
            let devtools =
                MenuItemBuilder::with_id("menu:toggle-devtools", l.toggle_devtools).build(app)?;
            builder = builder
                .item(&reload)
                .item(&term)
                .item(&atelier)
                .separator()
                .item(&fs)
                .item(&devtools);
        }
        "help" => {
            let docs = MenuItemBuilder::with_id("menu:open-docs", l.documentation).build(app)?;
            let feedback = MenuItemBuilder::with_id("menu:open-feedback", l.feedback).build(app)?;
            let retry =
                MenuItemBuilder::with_id("menu:retry-connection", l.retry_connection).build(app)?;
            let logs = MenuItemBuilder::with_id("tray:open-logs", l.open_logs).build(app)?;
            builder = builder
                .item(&docs)
                .item(&feedback)
                .separator()
                .item(&retry)
                .item(&logs);
        }
        _ => {}
    }
    builder.build()
}

pub fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

pub fn handle_menu_event(app: &AppHandle, id: &str, core: &Arc<CoreState>) {
    if let Some(session_id) = id.strip_prefix("tray:session:") {
        show_main_window(app);
        let _ = app.emit("kimi:tray-select-session", session_id.to_string());
        return;
    }

    match id {
        "tray:show" => show_main_window(app),
        "tray:new-chat" => {
            show_main_window(app);
            let _ = app.emit("kimi:menu-action", "new-chat");
        }
        "tray:reload" => {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.eval("window.location.reload()");
            }
        }
        "tray:open-logs" => {
            let logs = core.logger.logs_dir().to_string_lossy().into_owned();
            let _ = crate::win32::open_in::open_path_in_app("explorer", &logs);
        }
        "tray:quit" => {
            *core.quitting.lock().unwrap_or_else(|e| e.into_inner()) = true;
            app.exit(0);
        }
        "menu:toggle-fullscreen" => {
            if let Some(win) = app.get_webview_window("main") {
                let next = !win.is_fullscreen().unwrap_or(false);
                let _ = win.set_fullscreen(next);
                let _ = app.emit("kimi:fullscreen-changed", next);
            }
        }
        "menu:toggle-devtools" => {
            if let Some(win) = app.get_webview_window("main") {
                if win.is_devtools_open() {
                    win.close_devtools();
                } else {
                    win.open_devtools();
                }
            }
        }
        "menu:open-docs" => {
            let _ = tauri_plugin_opener::open_url("https://kimi.com/code/docs", None::<&str>);
        }
        "menu:open-theme-atelier" => {
            show_main_window(app);
            let _ = app.emit("prism:toggle-atelier", true);
        }
        other => {
            if let Some(action) = other.strip_prefix("menu:") {
                show_main_window(app);
                let _ = app.emit("kimi:menu-action", action.to_string());
            }
        }
    }
}

pub fn setup_tray(app: &AppHandle, core: Arc<CoreState>) -> tauri::Result<()> {
    let locale = core.ui.lock().unwrap_or_else(|e| e.into_inner()).locale;
    let attention = core
        .tray_attention
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    let menu = build_tray_menu(app, locale, &attention)?;
    let core_for_menu = Arc::clone(&core);

    let mut tray_builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Kimi Code — Prism Sonata")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| {
            handle_menu_event(app, event.id().as_ref(), &core_for_menu);
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        tray_builder = tray_builder.icon(icon);
    }

    let _ = tray_builder.build(app)?;
    Ok(())
}

pub fn refresh_tray(app: &AppHandle, core: &CoreState) {
    let locale = core.ui.lock().unwrap_or_else(|e| e.into_inner()).locale;
    let attention = core
        .tray_attention
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Ok(menu) = build_tray_menu(app, locale, &attention) {
            let _ = tray.set_menu(Some(menu));
        }
        let total = attention.total_badge_count();
        let tooltip = if total > 0 {
            format!("Kimi Code — {total} pending")
        } else {
            "Kimi Code — Prism Sonata".to_string()
        };
        let _ = tray.set_tooltip(Some(tooltip));
    }
}

pub fn popup_menu_at(
    app: &AppHandle,
    core: &CoreState,
    menu_id: &str,
    x: f64,
    y: f64,
) -> Result<bool, String> {
    let locale = core.ui.lock().unwrap_or_else(|e| e.into_inner()).locale;
    let menu = build_windows_popup_menu(app, menu_id, locale).map_err(|e| e.to_string())?;
    let Some(win) = app.get_webview_window("main") else {
        return Ok(false);
    };
    win.popup_menu_at(&menu, Position::Logical(tauri::LogicalPosition::new(x, y)))
        .map_err(|e| e.to_string())?;
    Ok(true)
}
