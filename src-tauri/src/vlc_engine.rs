use libloading::Library;
use serde::{Deserialize, Serialize};
use std::ffi::{c_char, c_int, c_uint, c_void, CStr, CString};
use std::path::{Path, PathBuf};
use std::ptr;
use std::sync::Mutex;

#[cfg(windows)]
use windows::core::w;
#[cfg(windows)]
use windows::Win32::Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, WPARAM};
#[cfg(windows)]
use windows::Win32::System::LibraryLoader::{GetModuleHandleW, SetDllDirectoryW};

#[cfg(windows)]
extern "system" {
    fn CreateRectRgn(x1: c_int, y1: c_int, x2: c_int, y2: c_int) -> *mut c_void;
    fn CreateRoundRectRgn(
        x1: c_int,
        y1: c_int,
        x2: c_int,
        y2: c_int,
        w: c_int,
        h: c_int,
    ) -> *mut c_void;
    fn CombineRgn(
        hrgn_dst: *mut c_void,
        hrgn_src1: *mut c_void,
        hrgn_src2: *mut c_void,
        i_mode: c_int,
    ) -> c_int;
    fn DeleteObject(ho: *mut c_void) -> c_int;
    fn SetWindowRgn(h_wnd: *mut c_void, h_rgn: *mut c_void, b_redraw: c_int) -> c_int;
}
#[cfg(windows)]
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, LoadCursorW, RegisterClassW, SetWindowPos,
    ShowWindow, CS_DBLCLKS, HWND_TOP, IDC_ARROW, SWP_NOACTIVATE, SWP_SHOWWINDOW, SW_HIDE,
    WM_KEYDOWN, WM_LBUTTONDBLCLK, WM_LBUTTONUP, WM_MOUSEMOVE, WNDCLASSW, WS_CHILD,
    WS_CLIPCHILDREN, WS_CLIPSIBLINGS, WS_DISABLED,
};

static VLC_APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();
static LAST_MOVE_MS: AtomicU64 = AtomicU64::new(0);
static LAST_DBLCLICK_MS: AtomicU64 = AtomicU64::new(0);
static CLICK_SEQ: AtomicU64 = AtomicU64::new(0);

pub fn set_vlc_app_handle(app: AppHandle) {
    let _ = VLC_APP_HANDLE.set(app);
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[repr(C)]
struct LibvlcTrackDescription {
    i_id: c_int,
    psz_name: *mut c_char,
    p_next: *mut LibvlcTrackDescription,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VlcTrack {
    pub id: i32,
    pub name: String,
    pub kind: String, // "audio" | "subtitle"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VlcStateSnapshot {
    pub available: bool,
    pub active: bool,
    pub playing: bool,
    pub ended: bool,
    pub time_ms: i64,
    pub duration_ms: i64,
    pub rate: f32,
    pub volume: i32,
    pub muted: bool,
    pub audio_track: i32,
    pub spu_track: i32,
    pub version: String,
    pub hwdec: String,
    pub tracks: Vec<VlcTrack>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub struct VlcCutoutRect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    #[serde(default)]
    pub r: i32,
}

impl Default for VlcStateSnapshot {
    fn default() -> Self {
        Self {
            available: false,
            active: false,
            playing: false,
            ended: false,
            time_ms: 0,
            duration_ms: 0,
            rate: 1.0,
            volume: 100,
            muted: false,
            audio_track: -1,
            spu_track: -1,
            version: String::new(),
            hwdec: "d3d11va".to_string(),
            tracks: Vec::new(),
        }
    }
}

type FnVlcGetVersion = unsafe extern "C" fn() -> *const c_char;

type FnVlcNew = unsafe extern "C" fn(c_int, *const *const c_char) -> *mut c_void;
type FnVlcRelease = unsafe extern "C" fn(*mut c_void);
type FnMediaNewPath = unsafe extern "C" fn(*mut c_void, *const c_char) -> *mut c_void;
type FnMediaNewLocation = unsafe extern "C" fn(*mut c_void, *const c_char) -> *mut c_void;
type FnMediaRelease = unsafe extern "C" fn(*mut c_void);
type FnPlayerNewFromMedia = unsafe extern "C" fn(*mut c_void) -> *mut c_void;
type FnPlayerRelease = unsafe extern "C" fn(*mut c_void);
type FnPlayerSetHwnd = unsafe extern "C" fn(*mut c_void, *mut c_void);
type FnPlayerPlay = unsafe extern "C" fn(*mut c_void) -> c_int;
type FnPlayerSetPause = unsafe extern "C" fn(*mut c_void, c_int);
type FnPlayerStop = unsafe extern "C" fn(*mut c_void);
type FnPlayerIsPlaying = unsafe extern "C" fn(*mut c_void) -> c_int;
type FnPlayerGetTime = unsafe extern "C" fn(*mut c_void) -> i64;
type FnPlayerSetTime = unsafe extern "C" fn(*mut c_void, i64);
type FnPlayerGetLength = unsafe extern "C" fn(*mut c_void) -> i64;
type FnPlayerSetRate = unsafe extern "C" fn(*mut c_void, f32) -> c_int;
type FnPlayerGetRate = unsafe extern "C" fn(*mut c_void) -> f32;
type FnAudioSetVolume = unsafe extern "C" fn(*mut c_void, c_int) -> c_int;
type FnAudioGetVolume = unsafe extern "C" fn(*mut c_void) -> c_int;
type FnAudioSetMute = unsafe extern "C" fn(*mut c_void, c_int);
type FnAudioGetMute = unsafe extern "C" fn(*mut c_void) -> c_int;
type FnAudioGetTrack = unsafe extern "C" fn(*mut c_void) -> c_int;
type FnAudioSetTrack = unsafe extern "C" fn(*mut c_void, c_int) -> c_int;
type FnAudioGetTrackDesc = unsafe extern "C" fn(*mut c_void) -> *mut LibvlcTrackDescription;
type FnVideoGetSpu = unsafe extern "C" fn(*mut c_void) -> c_int;
type FnVideoSetSpu = unsafe extern "C" fn(*mut c_void, c_int) -> c_int;
type FnVideoGetSpuDesc = unsafe extern "C" fn(*mut c_void) -> *mut LibvlcTrackDescription;
type FnVideoSetSpuDelay = unsafe extern "C" fn(*mut c_void, i64) -> c_int;
type FnVideoSetAspectRatio = unsafe extern "C" fn(*mut c_void, *const c_char);
type FnVideoSetScale = unsafe extern "C" fn(*mut c_void, f32);
type FnTrackDescListRelease = unsafe extern "C" fn(*mut LibvlcTrackDescription);
type FnPlayerAddSlave =
    unsafe extern "C" fn(*mut c_void, c_int, *const c_char, bool) -> c_int;
type FnVideoSetMouseInput = unsafe extern "C" fn(*mut c_void, c_uint);
type FnVideoSetKeyInput = unsafe extern "C" fn(*mut c_void, c_uint);
type FnVideoSetCropGeometry = unsafe extern "C" fn(*mut c_void, *const c_char);
type FnVideoSetAdjustInt = unsafe extern "C" fn(*mut c_void, c_uint, c_int);
type FnVideoSetAdjustFloat = unsafe extern "C" fn(*mut c_void, c_uint, f32);
type FnAudioEqNewFromPreset = unsafe extern "C" fn(c_uint) -> *mut c_void;
type FnPlayerSetEq = unsafe extern "C" fn(*mut c_void, *mut c_void) -> c_int;
type FnAudioEqRelease = unsafe extern "C" fn(*mut c_void);
type FnPlayerGetState = unsafe extern "C" fn(*mut c_void) -> c_int;

struct VlcApi {
    _core_lib: Option<Library>,
    _vlc_lib: Library,
    libvlc_get_version: FnVlcGetVersion,
    libvlc_new: FnVlcNew,
    libvlc_release: FnVlcRelease,
    libvlc_media_new_path: FnMediaNewPath,
    libvlc_media_new_location: FnMediaNewLocation,
    libvlc_media_release: FnMediaRelease,
    libvlc_media_player_new_from_media: FnPlayerNewFromMedia,
    libvlc_media_player_release: FnPlayerRelease,
    libvlc_media_player_set_hwnd: FnPlayerSetHwnd,
    libvlc_media_player_play: FnPlayerPlay,
    libvlc_media_player_set_pause: FnPlayerSetPause,
    libvlc_media_player_stop: FnPlayerStop,
    libvlc_media_player_is_playing: FnPlayerIsPlaying,
    libvlc_media_player_get_time: FnPlayerGetTime,
    libvlc_media_player_set_time: FnPlayerSetTime,
    libvlc_media_player_get_length: FnPlayerGetLength,
    libvlc_media_player_set_rate: FnPlayerSetRate,
    libvlc_media_player_get_rate: FnPlayerGetRate,
    libvlc_audio_set_volume: FnAudioSetVolume,
    libvlc_audio_get_volume: FnAudioGetVolume,
    libvlc_audio_set_mute: FnAudioSetMute,
    libvlc_audio_get_mute: FnAudioGetMute,
    libvlc_audio_get_track: FnAudioGetTrack,
    libvlc_audio_set_track: FnAudioSetTrack,
    libvlc_audio_get_track_description: FnAudioGetTrackDesc,
    libvlc_video_get_spu: FnVideoGetSpu,
    libvlc_video_set_spu: FnVideoSetSpu,
    libvlc_video_get_spu_description: FnVideoGetSpuDesc,
    libvlc_video_set_spu_delay: FnVideoSetSpuDelay,
    libvlc_video_set_aspect_ratio: FnVideoSetAspectRatio,
    libvlc_video_set_scale: FnVideoSetScale,
    libvlc_track_description_list_release: FnTrackDescListRelease,
    libvlc_media_player_add_slave: FnPlayerAddSlave,
    libvlc_video_set_mouse_input: Option<FnVideoSetMouseInput>,
    libvlc_video_set_key_input: Option<FnVideoSetKeyInput>,
    libvlc_video_set_crop_geometry: Option<FnVideoSetCropGeometry>,
    libvlc_video_set_adjust_int: Option<FnVideoSetAdjustInt>,
    libvlc_video_set_adjust_float: Option<FnVideoSetAdjustFloat>,
    libvlc_audio_equalizer_new_from_preset: Option<FnAudioEqNewFromPreset>,
    libvlc_media_player_set_equalizer: Option<FnPlayerSetEq>,
    libvlc_audio_equalizer_release: Option<FnAudioEqRelease>,
    libvlc_media_player_get_state: Option<FnPlayerGetState>,
}

fn find_vlc_runtime_dir(resource_dir: Option<&Path>) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(res) = resource_dir {
        candidates.push(res.join("vlc-runtime"));
        candidates.push(res.to_path_buf());
    }
    if let Some(exe_dir) = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf())) {
        candidates.push(exe_dir.join("vlc-runtime"));
        candidates.push(exe_dir.join("resources").join("vlc-runtime"));
        candidates.push(exe_dir);
    }
    candidates.push(PathBuf::from(r"C:\Program Files\VideoLAN\VLC"));
    for dir in candidates {
        if dir.join("libvlc.dll").is_file() {
            return Some(dir);
        }
    }
    None
}

#[cfg(windows)]
fn set_dll_search_dir(dir: &Path) {
    let wide: Vec<u16> = dir
        .to_string_lossy()
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    unsafe {
        let _ = SetDllDirectoryW(windows::core::PCWSTR(wide.as_ptr()));
    }
}

#[cfg(not(windows))]
fn set_dll_search_dir(_dir: &Path) {}

impl VlcApi {
    unsafe fn load(resource_dir: Option<&Path>) -> Option<(Self, PathBuf, String)> {
        let dir = find_vlc_runtime_dir(resource_dir)?;
        set_dll_search_dir(&dir);
        let plugins_dir = dir.join("plugins");
        if plugins_dir.is_dir() {
            std::env::set_var("VLC_PLUGIN_PATH", &plugins_dir);
        }

        let core_path = dir.join("libvlccore.dll");
        let core_lib = if core_path.is_file() {
            Library::new(&core_path).ok()
        } else {
            None
        };
        let vlc_lib = Library::new(dir.join("libvlc.dll")).ok()?;

        macro_rules! sym {
            ($name:literal, $ty:ty) => {{
                let s: libloading::Symbol<$ty> = vlc_lib.get($name).ok()?;
                *s
            }};
        }

        let get_ver: FnVlcGetVersion = sym!(b"libvlc_get_version\0", FnVlcGetVersion);
        let version = CStr::from_ptr(get_ver()).to_string_lossy().to_string();

        let api = Self {
            libvlc_get_version: get_ver,
            libvlc_new: sym!(b"libvlc_new\0", FnVlcNew),
            libvlc_release: sym!(b"libvlc_release\0", FnVlcRelease),
            libvlc_media_new_path: sym!(b"libvlc_media_new_path\0", FnMediaNewPath),
            libvlc_media_new_location: sym!(b"libvlc_media_new_location\0", FnMediaNewLocation),
            libvlc_media_release: sym!(b"libvlc_media_release\0", FnMediaRelease),
            libvlc_media_player_new_from_media: sym!(
                b"libvlc_media_player_new_from_media\0",
                FnPlayerNewFromMedia
            ),
            libvlc_media_player_release: sym!(b"libvlc_media_player_release\0", FnPlayerRelease),
            libvlc_media_player_set_hwnd: sym!(b"libvlc_media_player_set_hwnd\0", FnPlayerSetHwnd),
            libvlc_media_player_play: sym!(b"libvlc_media_player_play\0", FnPlayerPlay),
            libvlc_media_player_set_pause: sym!(
                b"libvlc_media_player_set_pause\0",
                FnPlayerSetPause
            ),
            libvlc_media_player_stop: sym!(b"libvlc_media_player_stop\0", FnPlayerStop),
            libvlc_media_player_is_playing: sym!(
                b"libvlc_media_player_is_playing\0",
                FnPlayerIsPlaying
            ),
            libvlc_media_player_get_time: sym!(b"libvlc_media_player_get_time\0", FnPlayerGetTime),
            libvlc_media_player_set_time: sym!(b"libvlc_media_player_set_time\0", FnPlayerSetTime),
            libvlc_media_player_get_length: sym!(
                b"libvlc_media_player_get_length\0",
                FnPlayerGetLength
            ),
            libvlc_media_player_set_rate: sym!(b"libvlc_media_player_set_rate\0", FnPlayerSetRate),
            libvlc_media_player_get_rate: sym!(b"libvlc_media_player_get_rate\0", FnPlayerGetRate),
            libvlc_audio_set_volume: sym!(b"libvlc_audio_set_volume\0", FnAudioSetVolume),
            libvlc_audio_get_volume: sym!(b"libvlc_audio_get_volume\0", FnAudioGetVolume),
            libvlc_audio_set_mute: sym!(b"libvlc_audio_set_mute\0", FnAudioSetMute),
            libvlc_audio_get_mute: sym!(b"libvlc_audio_get_mute\0", FnAudioGetMute),
            libvlc_audio_get_track: sym!(b"libvlc_audio_get_track\0", FnAudioGetTrack),
            libvlc_audio_set_track: sym!(b"libvlc_audio_set_track\0", FnAudioSetTrack),
            libvlc_audio_get_track_description: sym!(
                b"libvlc_audio_get_track_description\0",
                FnAudioGetTrackDesc
            ),
            libvlc_video_get_spu: sym!(b"libvlc_video_get_spu\0", FnVideoGetSpu),
            libvlc_video_set_spu: sym!(b"libvlc_video_set_spu\0", FnVideoSetSpu),
            libvlc_video_get_spu_description: sym!(
                b"libvlc_video_get_spu_description\0",
                FnVideoGetSpuDesc
            ),
            libvlc_video_set_spu_delay: sym!(b"libvlc_video_set_spu_delay\0", FnVideoSetSpuDelay),
            libvlc_video_set_aspect_ratio: sym!(
                b"libvlc_video_set_aspect_ratio\0",
                FnVideoSetAspectRatio
            ),
            libvlc_video_set_scale: sym!(b"libvlc_video_set_scale\0", FnVideoSetScale),
            libvlc_track_description_list_release: sym!(
                b"libvlc_track_description_list_release\0",
                FnTrackDescListRelease
            ),
            libvlc_media_player_add_slave: sym!(
                b"libvlc_media_player_add_slave\0",
                FnPlayerAddSlave
            ),
            libvlc_video_set_mouse_input: vlc_lib
                .get::<FnVideoSetMouseInput>(b"libvlc_video_set_mouse_input\0")
                .ok()
                .map(|s| *s),
            libvlc_video_set_key_input: vlc_lib
                .get::<FnVideoSetKeyInput>(b"libvlc_video_set_key_input\0")
                .ok()
                .map(|s| *s),
            libvlc_video_set_crop_geometry: vlc_lib
                .get::<FnVideoSetCropGeometry>(b"libvlc_video_set_crop_geometry\0")
                .ok()
                .map(|s| *s),
            libvlc_video_set_adjust_int: vlc_lib
                .get::<FnVideoSetAdjustInt>(b"libvlc_video_set_adjust_int\0")
                .ok()
                .map(|s| *s),
            libvlc_video_set_adjust_float: vlc_lib
                .get::<FnVideoSetAdjustFloat>(b"libvlc_video_set_adjust_float\0")
                .ok()
                .map(|s| *s),
            libvlc_audio_equalizer_new_from_preset: vlc_lib
                .get::<FnAudioEqNewFromPreset>(b"libvlc_audio_equalizer_new_from_preset\0")
                .ok()
                .map(|s| *s),
            libvlc_media_player_set_equalizer: vlc_lib
                .get::<FnPlayerSetEq>(b"libvlc_media_player_set_equalizer\0")
                .ok()
                .map(|s| *s),
            libvlc_audio_equalizer_release: vlc_lib
                .get::<FnAudioEqRelease>(b"libvlc_audio_equalizer_release\0")
                .ok()
                .map(|s| *s),
            libvlc_media_player_get_state: vlc_lib
                .get::<FnPlayerGetState>(b"libvlc_media_player_get_state\0")
                .ok()
                .map(|s| *s),
            _core_lib: core_lib,
            _vlc_lib: vlc_lib,
        };
        Some((api, dir, version))
    }
}

struct VlcInner {
    api: Option<VlcApi>,
    runtime_dir: Option<PathBuf>,
    version: String,
    hwdec: String,
    instance: *mut c_void,
    player: *mut c_void,
    child_hwnd: isize,
    #[allow(dead_code)]
    last_viewport: Option<(i32, i32, i32, i32, i32, Vec<(i32, i32, i32, i32, i32)>)>,
    #[allow(dead_code)]
    viewport_visible: bool,
}

unsafe impl Send for VlcInner {}

pub struct VlcController {
    inner: Mutex<VlcInner>,
}

impl VlcController {
    pub fn new(resource_dir: Option<PathBuf>) -> Self {
        let (api, runtime_dir, version) = unsafe {
            match VlcApi::load(resource_dir.as_deref()) {
                Some((a, d, v)) => (Some(a), Some(d), v),
                None => (None, None, String::new()),
            }
        };
        Self {
            inner: Mutex::new(VlcInner {
                api,
                runtime_dir,
                version,
                hwdec: "d3d11va".to_string(),
                instance: ptr::null_mut(),
                player: ptr::null_mut(),
                child_hwnd: 0,
                last_viewport: None,
                viewport_visible: false,
            }),
        }
    }

    pub fn version(&self) -> String {
        self.inner.lock().map(|g| g.version.clone()).unwrap_or_default()
    }

    pub fn is_available(&self) -> bool {
        self.inner
            .lock()
            .map(|g| g.api.is_some())
            .unwrap_or(false)
    }

    #[cfg(windows)]
    fn ensure_child_hwnd(parent_hwnd: isize, inner: &mut VlcInner) -> isize {
        if inner.child_hwnd != 0 {
            return inner.child_hwnd;
        }
        unsafe {
            let hinst = GetModuleHandleW(None).unwrap_or_default();
            let class_name = w!("MicaVlcViewport");
            let wc = WNDCLASSW {
                style: CS_DBLCLKS,
                lpfnWndProc: Some(vlc_wnd_proc),
                hInstance: hinst.into(),
                hCursor: LoadCursorW(None, IDC_ARROW).unwrap_or_default(),
                lpszClassName: class_name,
                ..Default::default()
            };
            let _ = RegisterClassW(&wc);
            let hwnd = CreateWindowExW(
                Default::default(),
                class_name,
                w!("MICA Cinema"),
                WS_CHILD | WS_CLIPSIBLINGS | WS_CLIPCHILDREN | WS_DISABLED,
                0,
                0,
                0,
                0,
                HWND(parent_hwnd as *mut c_void),
                None,
                HINSTANCE::from(hinst),
                None,
            )
            .unwrap_or_default();
            if hwnd.0 as isize != 0 {
                let _ = SetWindowPos(hwnd, HWND_TOP, 0, 0, 0, 0, SWP_NOACTIVATE);
            }
            inner.child_hwnd = hwnd.0 as isize;
            inner.last_viewport = None;
            inner.viewport_visible = false;
            inner.child_hwnd
        }
    }

    #[cfg(not(windows))]
    fn ensure_child_hwnd(_parent_hwnd: isize, _inner: &mut VlcInner) -> isize {
        0
    }

    pub fn open(
        &self,
        parent_hwnd: isize,
        path_or_url: &str,
        hwdec: &str,
        resume_ms: i64,
    ) -> Result<VlcStateSnapshot, String> {
        let mut inner = self.inner.lock().map_err(|_| "VLC lock poisoned")?;
        if inner.api.is_none() {
            return Ok(VlcStateSnapshot::default());
        }

        unsafe {
            // Clean up previous player safely (detach HWND before release)
            if !inner.player.is_null() {
                if let Some(api) = &inner.api {
                    (api.libvlc_media_player_stop)(inner.player);
                    (api.libvlc_media_player_set_hwnd)(inner.player, ptr::null_mut());
                    (api.libvlc_media_player_release)(inner.player);
                }
                inner.player = ptr::null_mut();
            }

            if inner.instance.is_null() {
                let plugin_path = inner
                    .runtime_dir
                    .as_ref()
                    .map(|d| d.join("plugins"))
                    .filter(|p| p.is_dir())
                    .map(|p| format!("--plugin-path={}", p.to_string_lossy()));

                let hw_flag = match hwdec {
                    "d3d11va" => "--avcodec-hw=d3d11va",
                    "dxva2" => "--avcodec-hw=dxva2",
                    "vulkan" => "--avcodec-hw=any",
                    _ => "--avcodec-hw=any",
                };

                inner.hwdec = hwdec.to_string();
                let mut args_c = vec![
                    CString::new("--no-video-title-show").unwrap(),
                    CString::new("--sub-autodetect-file").unwrap(),
                    CString::new("--network-caching=1000").unwrap(),
                    CString::new("--file-caching=300").unwrap(),
                    CString::new("--vout=direct3d11").unwrap(),
                    CString::new(hw_flag).unwrap(),
                ];
                if let Some(pp) = plugin_path {
                    if let Ok(cs) = CString::new(pp) {
                        args_c.push(cs);
                    }
                }
                let ptrs: Vec<*const c_char> = args_c.iter().map(|s| s.as_ptr()).collect();
                let api = inner.api.as_ref().unwrap();
                inner.instance = (api.libvlc_new)(ptrs.len() as c_int, ptrs.as_ptr());
                if inner.instance.is_null() {
                    return Err("Failed to initialize libVLC instance.".to_string());
                }
            }

            let c_target =
                CString::new(path_or_url).map_err(|_| "Invalid media path".to_string())?;
            let is_url = path_or_url.starts_with("http://") || path_or_url.starts_with("https://");

            let child = if parent_hwnd != 0 {
                Self::ensure_child_hwnd(parent_hwnd, &mut inner)
            } else {
                0
            };

            let api = inner.api.as_ref().unwrap();
            let media = if is_url {
                (api.libvlc_media_new_location)(inner.instance, c_target.as_ptr())
            } else {
                (api.libvlc_media_new_path)(inner.instance, c_target.as_ptr())
            };
            if media.is_null() {
                return Err("libVLC could not open media.".to_string());
            }

            let player = (api.libvlc_media_player_new_from_media)(media);
            (api.libvlc_media_release)(media);
            if player.is_null() {
                return Err("libVLC could not create media player.".to_string());
            }

            if child != 0 {
                (api.libvlc_media_player_set_hwnd)(player, child as *mut c_void);
            }
            if let Some(f) = api.libvlc_video_set_mouse_input {
                f(player, 0);
            }
            if let Some(f) = api.libvlc_video_set_key_input {
                f(player, 0);
            }

            if (api.libvlc_media_player_play)(player) != 0 {
                (api.libvlc_media_player_release)(player);
                return Err("libVLC playback failed to start.".to_string());
            }

            if resume_ms > 2000 {
                (api.libvlc_media_player_set_time)(player, resume_ms);
            }

            inner.player = player;
        }

        Ok(self.snapshot_locked(&inner))
    }

    pub fn hide_viewport(&self) {
        #[cfg(windows)]
        if let Ok(mut inner) = self.inner.lock() {
            if inner.child_hwnd != 0 && inner.viewport_visible {
                let hwnd = HWND(inner.child_hwnd as *mut c_void);
                unsafe {
                    let _ = ShowWindow(hwnd, SW_HIDE);
                }
                inner.viewport_visible = false;
                inner.last_viewport = None;
            }
        }
    }

    pub fn set_viewport(&self, x: i32, y: i32, w: i32, h: i32, corner_radius: i32, cutouts: Vec<VlcCutoutRect>) {
        #[cfg(windows)]
        if let Ok(mut inner) = self.inner.lock() {
            if inner.child_hwnd != 0 {
                let hwnd = HWND(inner.child_hwnd as *mut c_void);
                unsafe {
                    if w <= 0 || h <= 0 {
                        if inner.viewport_visible {
                            let _ = ShowWindow(hwnd, SW_HIDE);
                            inner.viewport_visible = false;
                            inner.last_viewport = None;
                        }
                    } else if w < 32 || h < 32 {
                        return;
                    } else {
                        let cr = corner_radius.max(0);
                        let cut_tuples: Vec<(i32, i32, i32, i32, i32)> = cutouts
                            .iter()
                            .filter(|c| c.w > 0 && c.h > 0)
                            .map(|c| (c.x, c.y, c.w, c.h, c.r.max(0)))
                            .collect();
                        let next = (x, y, w, h, cr, cut_tuples.clone());
                        if inner.viewport_visible && inner.last_viewport.as_ref() == Some(&next) {
                            return;
                        }
                        let _ = SetWindowPos(
                            hwnd,
                            HWND_TOP,
                            x,
                            y,
                            w,
                            h,
                            SWP_NOACTIVATE | SWP_SHOWWINDOW,
                        );
                        let rgn = if cr > 0 {
                            CreateRoundRectRgn(0, 0, w + 1, h + 1, cr * 2, cr * 2)
                        } else {
                            CreateRectRgn(0, 0, w, h)
                        };
                        if !rgn.is_null() {
                            const RGN_DIFF_MODE: c_int = 4;
                            for (cx, cy, cw, ch, cr_cut) in &cut_tuples {
                                let cut = if *cr_cut > 0 {
                                    CreateRoundRectRgn(*cx, *cy, cx + cw + 1, cy + ch + 1, cr_cut * 2, cr_cut * 2)
                                } else {
                                    CreateRectRgn(*cx, *cy, cx + cw, cy + ch)
                                };
                                if !cut.is_null() {
                                    CombineRgn(rgn, rgn, cut, RGN_DIFF_MODE);
                                    DeleteObject(cut);
                                }
                            }
                            if SetWindowRgn(hwnd.0, rgn, 1) == 0 {
                                DeleteObject(rgn);
                            }
                        }
                        inner.last_viewport = Some(next);
                        inner.viewport_visible = true;
                    }
                }
            }
        }
        #[cfg(not(windows))]
        let _ = (x, y, w, h, corner_radius, cutouts);
    }

    pub fn stop(&self) {
        if let Ok(mut inner) = self.inner.lock() {
            unsafe {
                if !inner.player.is_null() {
                    if let Some(api) = &inner.api {
                        (api.libvlc_media_player_stop)(inner.player);
                        (api.libvlc_media_player_set_hwnd)(inner.player, ptr::null_mut());
                        (api.libvlc_media_player_release)(inner.player);
                    }
                    inner.player = ptr::null_mut();
                }
            }
            #[cfg(windows)]
            if inner.child_hwnd != 0 && inner.viewport_visible {
                unsafe {
                    let _ = ShowWindow(HWND(inner.child_hwnd as *mut c_void), SW_HIDE);
                }
                inner.viewport_visible = false;
                inner.last_viewport = None;
            }
        }
    }

    pub fn get_state(&self) -> VlcStateSnapshot {
        match self.inner.lock() {
            Ok(inner) => self.snapshot_locked(&inner),
            Err(_) => VlcStateSnapshot::default(),
        }
    }

    pub fn command(&self, cmd: &str, arg_str: Option<&str>, arg_num: Option<f64>) -> Result<VlcStateSnapshot, String> {
        let mut inner = self.inner.lock().map_err(|_| "VLC lock poisoned")?;
        let Some(api) = &inner.api else {
            return Err("libVLC runtime not available.".to_string());
        };
        if inner.player.is_null() {
            return Ok(self.snapshot_locked(&inner));
        }
        let p = inner.player;
        unsafe {
            match cmd {
                "play" => {
                    (api.libvlc_media_player_set_pause)(p, 0);
                }
                "pause" => {
                    (api.libvlc_media_player_set_pause)(p, 1);
                }
                "toggle" => {
                    let playing = (api.libvlc_media_player_is_playing)(p) != 0;
                    (api.libvlc_media_player_set_pause)(p, if playing { 1 } else { 0 });
                }
                "stop" => {
                    (api.libvlc_media_player_stop)(p);
                    (api.libvlc_media_player_release)(p);
                    inner.player = ptr::null_mut();
                    #[cfg(windows)]
                    if inner.child_hwnd != 0 {
                        let _ = ShowWindow(HWND(inner.child_hwnd as *mut c_void), SW_HIDE);
                    }
                    return Ok(self.snapshot_locked(&inner));
                }
                "seek_ms" => {
                    if let Some(ms) = arg_num {
                        (api.libvlc_media_player_set_time)(p, (ms as i64).max(0));
                    }
                }
                "set_rate" => {
                    if let Some(rate) = arg_num {
                        let _ = (api.libvlc_media_player_set_rate)(p, (rate as f32).clamp(0.25, 4.0));
                    }
                }
                "set_volume" => {
                    if let Some(vol) = arg_num {
                        let _ = (api.libvlc_audio_set_volume)(p, (vol as i32).clamp(0, 200));
                    }
                }
                "set_mute" => {
                    let m = arg_num.unwrap_or(0.0) > 0.5;
                    (api.libvlc_audio_set_mute)(p, if m { 1 } else { 0 });
                }
                "set_audio_track" => {
                    if let Some(id) = arg_num {
                        let _ = (api.libvlc_audio_set_track)(p, id as i32);
                    }
                }
                "set_spu_track" => {
                    if let Some(id) = arg_num {
                        let _ = (api.libvlc_video_set_spu)(p, id as i32);
                    }
                }
                "set_spu_delay_ms" => {
                    if let Some(ms) = arg_num {
                        let _ = (api.libvlc_video_set_spu_delay)(p, (ms as i64) * 1000);
                    }
                }
                "add_subtitle" => {
                    if let Some(path) = arg_str {
                        let uri = if path.starts_with("http") || path.starts_with("file://") {
                            path.to_string()
                        } else {
                            format!("file:///{}", path.replace('\\', "/"))
                        };
                        if let Ok(cs) = CString::new(uri) {
                            let _ = (api.libvlc_media_player_add_slave)(p, 0, cs.as_ptr(), true);
                        }
                    }
                }
                "set_aspect" => {
                    if let Some(ratio) = arg_str {
                        if ratio == "auto" || ratio == "fit" {
                            (api.libvlc_video_set_aspect_ratio)(p, ptr::null());
                            if let Some(crop) = api.libvlc_video_set_crop_geometry {
                                crop(p, ptr::null());
                            }
                            (api.libvlc_video_set_scale)(p, 0.0);
                        } else if ratio == "fill" {
                            (api.libvlc_video_set_aspect_ratio)(p, ptr::null());
                            if let Ok(cs) = CString::new("16:9") {
                                if let Some(crop) = api.libvlc_video_set_crop_geometry {
                                    crop(p, cs.as_ptr());
                                }
                            }
                        } else if let Ok(cs) = CString::new(ratio) {
                            if let Some(crop) = api.libvlc_video_set_crop_geometry {
                                crop(p, ptr::null());
                            }
                            (api.libvlc_video_set_aspect_ratio)(p, cs.as_ptr());
                        }
                    }
                }
                "set_scale" => {
                    if let Some(scale) = arg_num {
                        (api.libvlc_video_set_scale)(p, scale as f32);
                    }
                }
                "set_brightness" => {
                    if let Some(pct) = arg_num {
                        if let (Some(adj_int), Some(adj_flt)) =
                            (api.libvlc_video_set_adjust_int, api.libvlc_video_set_adjust_float)
                        {
                            // option 0 = libvlc_adjust_Enable, option 2 = libvlc_adjust_Brightness (0.0..2.0, default 1.0)
                            adj_int(p, 0, 1);
                            adj_flt(p, 2, (pct as f32 / 100.0).clamp(0.2, 2.0));
                        }
                    }
                }
                "set_equalizer" => {
                    if let Some(preset_id) = arg_num {
                        if let Some(set_eq) = api.libvlc_media_player_set_equalizer {
                            let idx = preset_id as i32;
                            if idx <= 0 {
                                let _ = set_eq(p, ptr::null_mut());
                            } else if let (Some(new_eq), Some(rel_eq)) = (
                                api.libvlc_audio_equalizer_new_from_preset,
                                api.libvlc_audio_equalizer_release,
                            ) {
                                let eq = new_eq((idx - 1) as c_uint);
                                if !eq.is_null() {
                                    let _ = set_eq(p, eq);
                                    rel_eq(eq);
                                }
                            }
                        }
                    }
                }
                _ => {}
            }
        }
        Ok(self.snapshot_locked(&inner))
    }

    fn snapshot_locked(&self, inner: &VlcInner) -> VlcStateSnapshot {
        let Some(api) = &inner.api else {
            return VlcStateSnapshot::default();
        };
        if inner.player.is_null() {
            return VlcStateSnapshot {
                available: true,
                ..Default::default()
            };
        }
        let p = inner.player;
        unsafe {
            let playing = (api.libvlc_media_player_is_playing)(p) != 0;
            let ended = api
                .libvlc_media_player_get_state
                .map(|f| f(p) == 6)
                .unwrap_or(false);
            let time_ms = (api.libvlc_media_player_get_time)(p).max(0);
            let duration_ms = (api.libvlc_media_player_get_length)(p).max(0);
            let rate = (api.libvlc_media_player_get_rate)(p);
            let volume = (api.libvlc_audio_get_volume)(p);
            let muted = (api.libvlc_audio_get_mute)(p) != 0;
            let audio_track = (api.libvlc_audio_get_track)(p);
            let spu_track = (api.libvlc_video_get_spu)(p);

            let mut tracks = Vec::new();
            let audio_desc = (api.libvlc_audio_get_track_description)(p);
            if !audio_desc.is_null() {
                let mut cur = audio_desc;
                while !cur.is_null() {
                    let name = if (*cur).psz_name.is_null() {
                        format!("Audio {}", (*cur).i_id)
                    } else {
                        CStr::from_ptr((*cur).psz_name).to_string_lossy().to_string()
                    };
                    tracks.push(VlcTrack {
                        id: (*cur).i_id,
                        name,
                        kind: "audio".to_string(),
                    });
                    cur = (*cur).p_next;
                }
                (api.libvlc_track_description_list_release)(audio_desc);
            }

            let spu_desc = (api.libvlc_video_get_spu_description)(p);
            if !spu_desc.is_null() {
                let mut cur = spu_desc;
                while !cur.is_null() {
                    let name = if (*cur).psz_name.is_null() {
                        format!("Subtitle {}", (*cur).i_id)
                    } else {
                        CStr::from_ptr((*cur).psz_name).to_string_lossy().to_string()
                    };
                    tracks.push(VlcTrack {
                        id: (*cur).i_id,
                        name,
                        kind: "subtitle".to_string(),
                    });
                    cur = (*cur).p_next;
                }
                (api.libvlc_track_description_list_release)(spu_desc);
            }

            VlcStateSnapshot {
                available: true,
                active: true,
                playing,
                ended,
                time_ms,
                duration_ms,
                rate,
                volume,
                muted,
                audio_track,
                spu_track,
                version: inner.version.clone(),
                hwdec: inner.hwdec.clone(),
                tracks,
            }
        }
    }
}

impl Drop for VlcController {
    fn drop(&mut self) {
        if let Ok(mut inner) = self.inner.lock() {
            unsafe {
                let funcs = inner.api.as_ref().map(|api| {
                    (
                        api.libvlc_media_player_stop,
                        api.libvlc_media_player_release,
                        api.libvlc_release,
                    )
                });
                if let Some((stop_fn, rel_player, rel_inst)) = funcs {
                    if !inner.player.is_null() {
                        (stop_fn)(inner.player);
                        (rel_player)(inner.player);
                        inner.player = ptr::null_mut();
                    }
                    if !inner.instance.is_null() {
                        (rel_inst)(inner.instance);
                        inner.instance = ptr::null_mut();
                    }
                }
                #[cfg(windows)]
                if inner.child_hwnd != 0 {
                    let _ = DestroyWindow(HWND(inner.child_hwnd as *mut c_void));
                    inner.child_hwnd = 0;
                }
            }
        }
    }
}

#[cfg(windows)]
unsafe extern "system" fn vlc_wnd_proc(
    hwnd: HWND,
    msg: c_uint,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match msg {
        WM_MOUSEMOVE => {
            let now = now_ms();
            let prev = LAST_MOVE_MS.load(Ordering::Relaxed);
            if now.saturating_sub(prev) >= 150 {
                LAST_MOVE_MS.store(now, Ordering::Relaxed);
                if let Some(app) = VLC_APP_HANDLE.get() {
                    let _ = app.emit("vlc:pointer-move", ());
                }
            }
        }
        WM_LBUTTONDBLCLK => {
            LAST_DBLCLICK_MS.store(now_ms(), Ordering::SeqCst);
            CLICK_SEQ.fetch_add(1, Ordering::SeqCst);
            if let Some(app) = VLC_APP_HANDLE.get() {
                let _ = app.emit("vlc:dblclick", ());
            }
            return LRESULT(0);
        }
        WM_LBUTTONUP => {
            let now = now_ms();
            if now.saturating_sub(LAST_DBLCLICK_MS.load(Ordering::SeqCst)) >= 350 {
                if let Some(app) = VLC_APP_HANDLE.get() {
                    let _ = app.emit("vlc:click", ());
                }
            }
        }
        WM_KEYDOWN => {
            if let Some(app) = VLC_APP_HANDLE.get() {
                match wparam.0 {
                    0x1B => {
                        let _ = app.emit("vlc:escape", ());
                        return LRESULT(0);
                    }
                    0x20 => {
                        let _ = app.emit("vlc:toggle-play", ());
                        return LRESULT(0);
                    }
                    0x27 => {
                        let _ = app.emit("vlc:seek", 10i32);
                        return LRESULT(0);
                    }
                    0x25 => {
                        let _ = app.emit("vlc:seek", -10i32);
                        return LRESULT(0);
                    }
                    0x46 => {
                        let _ = app.emit("vlc:fullscreen", ());
                        return LRESULT(0);
                    }
                    _ => {}
                }
            }
        }
        0x020A => {
            // WM_MOUSEWHEEL: high word of wparam is signed wheel delta
            let delta = ((wparam.0 >> 16) & 0xFFFF) as i16;
            if delta != 0 {
                if let Some(app) = VLC_APP_HANDLE.get() {
                    let _ = app.emit("vlc:wheel", if delta > 0 { 1i32 } else { -1i32 });
                }
                return LRESULT(0);
            }
        }
        _ => {}
    }
    DefWindowProcW(hwnd, msg, wparam, lparam)
}
