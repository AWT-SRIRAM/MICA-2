use adblock::engine::Engine;
use adblock::lists::{FilterSet, ParseOptions};
use adblock::request::Request;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

const MICA_SHIELD_RULES: &[&str] = &[
    "||doubleclick.net^",
    "||googlesyndication.com^",
    "||googleadservices.com^",
    "||adservice.google.com^",
    "||pagead2.googlesyndication.com^",
    "||youtube.com/api/stats/ads^",
    "||youtube.com/pagead/^",
    "||youtube.com/ptracking^",
    "||youtube.com/get_midroll_info^",
    "||googlevideo.com/videoplayback*&oad=^",
    "||taboola.com^",
    "||outbrain.com^",
    "||popads.net^",
    "||popcash.net^",
    "||propellerads.com^",
    "||adnxs.com^",
    "||pubmatic.com^",
    "||rubiconproject.com^",
    "||criteo.com^",
    "||openx.net^",
    "||amazon-adsystem.com^",
    "||scorecardresearch.com^",
    "||quantserve.com^",
    "||moatads.com^",
    "||adsrvr.org^",
    "||zedo.com^",
    "||adcolony.com^",
    "||applovin.com^",
    "||unityads.unity3d.com^",
    "||yandex.ru/ads^",
    "||mc.yandex.ru^",
    "||facebook.com/tr^",
    "||connect.facebook.net/en_US/fbevents.js^",
    "||analytics.tiktok.com^",
];

pub const SHIELD_COSMETIC_SCRIPT: &str = r#"
(() => {
  if (window.__micaShieldInjected) return;
  window.__micaShieldInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    #masthead-ad, ytd-ad-slot-renderer, ytd-banner-promo-renderer,
    ytd-statement-banner-renderer, .ytp-ad-module, .ytp-ad-overlay-container,
    .ytp-ad-player-overlay, #player-ads, .video-ads, .ad-showing .html5-video-player {
      display: none !important;
    }
  `;
  (document.head || document.documentElement).appendChild(style);
  setInterval(() => {
    const skipBtn = document.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button');
    if (skipBtn && typeof skipBtn.click === 'function') skipBtn.click();
    const adOverlay = document.querySelector('.ad-showing video');
    if (adOverlay && Number.isFinite(adOverlay.duration) && adOverlay.duration > 0) {
      adOverlay.currentTime = adOverlay.duration;
    }
  }, 650);
})();
"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShieldStats {
    pub engine: String,
    pub rules_count: usize,
    pub blocked_count: u64,
    pub last_blocked_url: Option<String>,
}

pub struct ShieldEngine {
    engine: Mutex<Engine>,
    blocked_count: AtomicU64,
    last_blocked_url: Mutex<Option<String>>,
    rules_count: usize,
}

impl ShieldEngine {
    pub fn new() -> Self {
        let rules: Vec<String> = MICA_SHIELD_RULES.iter().map(|s| (*s).to_string()).collect();
        let rules_count = rules.len();
        let mut filter_set = FilterSet::new(true);
        filter_set.add_filters(&rules, ParseOptions::default());
        let engine = Engine::from_filter_set(filter_set, true);
        Self {
            engine: Mutex::new(engine),
            blocked_count: AtomicU64::new(0),
            last_blocked_url: Mutex::new(None),
            rules_count,
        }
    }

    pub fn check_url(&self, target_url: &str, source_url: &str, resource_type: &str) -> bool {
        let Ok(req) = Request::new(target_url, source_url, resource_type, "GET") else {
            return false;
        };
        let matched = self
            .engine
            .lock()
            .map(|eng| eng.check_network_request(&req).matched)
            .unwrap_or(false);
        if matched {
            self.blocked_count.fetch_add(1, Ordering::Relaxed);
            if let Ok(mut last) = self.last_blocked_url.lock() {
                *last = Some(target_url.to_string());
            }
        }
        matched
    }

    pub fn stats(&self) -> ShieldStats {
        ShieldStats {
            engine: "Brave adblock-rust".to_string(),
            rules_count: self.rules_count,
            blocked_count: self.blocked_count.load(Ordering::Relaxed),
            last_blocked_url: self.last_blocked_url.lock().ok().and_then(|g| g.clone()),
        }
    }
}
