const BADGE_RGB: (u8, u8, u8) = (0xE5, 0x48, 0x4D);

fn glyph_rows(ch: char) -> Option<[&'static str; 5]> {
    match ch {
        '0' => Some(["111", "101", "101", "101", "111"]),
        '1' => Some(["010", "110", "010", "010", "111"]),
        '2' => Some(["111", "001", "111", "100", "111"]),
        '3' => Some(["111", "001", "111", "001", "111"]),
        '4' => Some(["101", "101", "111", "001", "001"]),
        '5' => Some(["111", "100", "111", "001", "111"]),
        '6' => Some(["111", "100", "111", "101", "111"]),
        '7' => Some(["111", "001", "010", "010", "010"]),
        '8' => Some(["111", "101", "111", "101", "111"]),
        '9' => Some(["111", "101", "111", "001", "111"]),
        '+' => Some(["000", "010", "111", "010", "000"]),
        _ => None,
    }
}

pub fn badge_text(total: u32) -> String {
    if total == 0 {
        String::new()
    } else if total > 99 {
        "99+".to_string()
    } else {
        total.to_string()
    }
}

struct RoundedBox {
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    r: f32,
}

fn rounded_rect_coverage(px: f32, py: f32, rect: &RoundedBox, scale: f32) -> f32 {
    let cx = px.clamp(rect.x + rect.r, rect.x + rect.w - rect.r);
    let cy = py.clamp(rect.y + rect.r, rect.y + rect.h - rect.r);
    let dist = (px - cx).hypot(py - cy);
    ((rect.r - dist) * scale + 0.5).clamp(0.0, 1.0)
}

pub fn badge_pixels_bgra(size: usize, total: u32) -> Vec<u8> {
    let mut pixels = vec![0u8; size * size * 4];
    let text = badge_text(total);
    if text.is_empty() || size == 0 {
        return pixels;
    }

    let scale = size as f32 / 16.0;
    let chars: Vec<char> = text.chars().collect();
    let text_width = (chars.len() * 4 - 1) as f32;
    let box_width = 10.0f32.max(text_width + 4.0);
    let rect = RoundedBox {
        x: (16.0 - box_width) / 2.0,
        y: 3.0,
        w: box_width,
        h: 10.0,
        r: 5.0,
    };

    for y in 0..size {
        for x in 0..size {
            let cov = rounded_rect_coverage(
                (x as f32 + 0.5) / scale,
                (y as f32 + 0.5) / scale,
                &rect,
                scale,
            );
            if cov == 0.0 {
                continue;
            }
            let offset = (y * size + x) * 4;
            pixels[offset] = (BADGE_RGB.2 as f32 * cov).round() as u8;
            pixels[offset + 1] = (BADGE_RGB.1 as f32 * cov).round() as u8;
            pixels[offset + 2] = (BADGE_RGB.0 as f32 * cov).round() as u8;
            pixels[offset + 3] = (255.0 * cov).round() as u8;
        }
    }

    let text_x = ((16.0 - text_width) / 2.0).floor() as i32;
    let text_y = 5i32;
    for (ci, ch) in chars.iter().enumerate() {
        let Some(rows) = glyph_rows(*ch) else {
            continue;
        };
        for (gy, row) in rows.iter().enumerate() {
            for (gx, bit) in row.bytes().enumerate() {
                if bit != b'1' {
                    continue;
                }
                let sx = ((text_x + (ci as i32) * 4 + gx as i32) as f32 * scale).round() as usize;
                let sy = ((text_y + gy as i32) as f32 * scale).round() as usize;
                let span = scale.round().max(1.0) as usize;
                for py in sy..(sy + span).min(size) {
                    for px in sx..(sx + span).min(size) {
                        let offset = (py * size + px) * 4;
                        pixels[offset] = 255;
                        pixels[offset + 1] = 255;
                        pixels[offset + 2] = 255;
                        pixels[offset + 3] = 255;
                    }
                }
            }
        }
    }
    pixels
}

#[cfg(windows)]
pub fn flash_window_taskbar(hwnd_raw: isize, flash: bool) {
    use std::ffi::c_void;
    use std::mem::size_of;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        FlashWindowEx, FLASHWINFO, FLASHW_ALL, FLASHW_STOP, FLASHW_TIMERNOFG,
    };
    if hwnd_raw == 0 {
        return;
    }
    let info = FLASHWINFO {
        cbSize: size_of::<FLASHWINFO>() as u32,
        hwnd: HWND(hwnd_raw as *mut c_void),
        dwFlags: if flash {
            FLASHW_ALL | FLASHW_TIMERNOFG
        } else {
            FLASHW_STOP
        },
        uCount: if flash { 3 } else { 0 },
        dwTimeout: 0,
    };
    unsafe {
        let _ = FlashWindowEx(&info);
    }
}

#[cfg(not(windows))]
pub fn flash_window_taskbar(_hwnd_raw: isize, _flash: bool) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_badge_text_matching_upstream_contract() {
        assert_eq!(badge_text(0), "");
        assert_eq!(badge_text(1), "1");
        assert_eq!(badge_text(42), "42");
        assert_eq!(badge_text(99), "99");
        assert_eq!(badge_text(100), "99+");
    }

    #[test]
    fn renders_non_empty_bgra_pixels_for_positive_count() {
        let empty = badge_pixels_bgra(16, 0);
        assert!(empty.iter().all(|&b| b == 0));

        let non_empty = badge_pixels_bgra(16, 7);
        assert_eq!(non_empty.len(), 16 * 16 * 4);
        assert!(non_empty.contains(&255));
    }
}
