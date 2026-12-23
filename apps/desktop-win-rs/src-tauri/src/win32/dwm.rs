use crate::theme_config::WindowsBackdrop;

#[cfg(windows)]
pub fn apply_window_appearance(
    hwnd_raw: isize,
    is_dark: bool,
    backdrop: WindowsBackdrop,
    border_rgb: (u8, u8, u8),
) {
    use std::ffi::c_void;
    use std::mem::size_of;
    use windows::Win32::Foundation::{BOOL, HWND};
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_SYSTEMBACKDROP_TYPE,
        DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
        DWM_SYSTEMBACKDROP_TYPE, DWM_WINDOW_CORNER_PREFERENCE,
    };

    if hwnd_raw == 0 {
        return;
    }
    let hwnd = HWND(hwnd_raw as *mut c_void);

    let dark_val: BOOL = if is_dark { BOOL(1) } else { BOOL(0) };
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_IMMERSIVE_DARK_MODE,
            (&dark_val as *const BOOL).cast::<c_void>(),
            size_of::<BOOL>() as u32,
        );

        let corner: DWM_WINDOW_CORNER_PREFERENCE = DWMWCP_ROUND;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            (&corner as *const DWM_WINDOW_CORNER_PREFERENCE).cast::<c_void>(),
            size_of::<DWM_WINDOW_CORNER_PREFERENCE>() as u32,
        );

        let backdrop_val: DWM_SYSTEMBACKDROP_TYPE = match backdrop {
            WindowsBackdrop::Solid => DWM_SYSTEMBACKDROP_TYPE(1),
            WindowsBackdrop::Mica => DWM_SYSTEMBACKDROP_TYPE(2),
            WindowsBackdrop::Acrylic => DWM_SYSTEMBACKDROP_TYPE(3),
            WindowsBackdrop::MicaAlt => DWM_SYSTEMBACKDROP_TYPE(4),
        };
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_SYSTEMBACKDROP_TYPE,
            (&backdrop_val as *const DWM_SYSTEMBACKDROP_TYPE).cast::<c_void>(),
            size_of::<DWM_SYSTEMBACKDROP_TYPE>() as u32,
        );

        let colorref: u32 =
            (border_rgb.0 as u32) | ((border_rgb.1 as u32) << 8) | ((border_rgb.2 as u32) << 16);
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_BORDER_COLOR,
            (&colorref as *const u32).cast::<c_void>(),
            size_of::<u32>() as u32,
        );
    }
}

#[cfg(not(windows))]
pub fn apply_window_appearance(
    _hwnd_raw: isize,
    _is_dark: bool,
    _backdrop: WindowsBackdrop,
    _border_rgb: (u8, u8, u8),
) {
}

pub fn rgb_to_win32_colorref(rgb: (u8, u8, u8)) -> u32 {
    (rgb.0 as u32) | ((rgb.1 as u32) << 8) | ((rgb.2 as u32) << 16)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_rgb_as_win32_bgr_colorref() {
        assert_eq!(rgb_to_win32_colorref((0x5C, 0x72, 0xBA)), 0x00BA725C);
        assert_eq!(rgb_to_win32_colorref((0xFF, 0x00, 0x10)), 0x001000FF);
    }
}
