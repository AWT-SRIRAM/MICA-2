use std::path::{Path, PathBuf};

fn fnv1a_64(input: &str) -> u64 {
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in input.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

pub fn thumb_cache_path(video_path: &str, thumb_dir: &Path) -> PathBuf {
    let hash = fnv1a_64(video_path);
    thumb_dir.join(format!("{hash:016x}.jpg"))
}

#[cfg(windows)]
pub fn extract_video_thumbnail(video_path: &str, thumb_dir: &Path) -> Option<String> {
    use image::codecs::jpeg::JpegEncoder;
    use image::{ColorType, RgbImage};
    use std::fs::File;
    use windows::core::HSTRING;
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::{
        DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO,
        BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP,
    };
    use windows::Win32::System::Com::{
        CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{
        IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK,
        SIIGBF_THUMBNAILONLY,
    };

    if std::fs::create_dir_all(thumb_dir).is_err() {
        return None;
    }

    let out_path = thumb_cache_path(video_path, thumb_dir);
    if out_path.is_file() && out_path.metadata().map(|m| m.len() > 0).unwrap_or(false) {
        return Some(out_path.to_string_lossy().to_string());
    }

    if !Path::new(video_path).is_file() {
        return None;
    }

    unsafe {
        let hr_init = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let should_uninit = hr_init.is_ok();

        let result = (|| -> Option<String> {
            let wide_path = HSTRING::from(video_path);
            let factory: IShellItemImageFactory =
                SHCreateItemFromParsingName(&wide_path, None).ok()?;

            let size = SIZE { cx: 480, cy: 270 };
            let hbmp: HBITMAP = factory
                .GetImage(size, SIIGBF_THUMBNAILONLY | SIIGBF_BIGGERSIZEOK)
                .or_else(|_| factory.GetImage(size, SIIGBF_BIGGERSIZEOK))
                .ok()?;

            let mut bmp = BITMAP::default();
            let got = GetObjectW(
                hbmp,
                std::mem::size_of::<BITMAP>() as i32,
                Some(&mut bmp as *mut _ as *mut std::ffi::c_void),
            );
            if got == 0 || bmp.bmWidth <= 0 || bmp.bmHeight <= 0 {
                let _ = DeleteObject(hbmp);
                return None;
            }

            let width = bmp.bmWidth as u32;
            let height = bmp.bmHeight as u32;

            let mut bmi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: width as i32,
                    biHeight: -(height as i32),
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    biSizeImage: 0,
                    biXPelsPerMeter: 0,
                    biYPelsPerMeter: 0,
                    biClrUsed: 0,
                    biClrImportant: 0,
                },
                bmiColors: [Default::default()],
            };

            let mut bgra = vec![0u8; (width * height * 4) as usize];
            let hdc = GetDC(None);
            let lines = GetDIBits(
                hdc,
                hbmp,
                0,
                height,
                Some(bgra.as_mut_ptr() as *mut std::ffi::c_void),
                &mut bmi,
                DIB_RGB_COLORS,
            );
            ReleaseDC(None, hdc);
            let _ = DeleteObject(hbmp);

            if lines == 0 {
                return None;
            }

            let mut rgb = Vec::with_capacity((width * height * 3) as usize);
            for px in bgra.chunks_exact(4) {
                rgb.push(px[2]);
                rgb.push(px[1]);
                rgb.push(px[0]);
            }

            let img = RgbImage::from_raw(width, height, rgb)?;
            let mut file = File::create(&out_path).ok()?;
            let mut encoder = JpegEncoder::new_with_quality(&mut file, 82);
            encoder
                .encode(img.as_raw(), width, height, ColorType::Rgb8.into())
                .ok()?;

            Some(out_path.to_string_lossy().to_string())
        })();

        if should_uninit {
            CoUninitialize();
        }
        result
    }
}

#[cfg(not(windows))]
pub fn extract_video_thumbnail(_video_path: &str, _thumb_dir: &Path) -> Option<String> {
    None
}
