# MICA-2 Exact Architecture Flowchart & Implementation Blueprint

An exact, audited system flowchart and step-by-step implementation guide for **`AWT-SRIRAM/MICA-2`** (Web PWA on Cloudflare + Windows 10/11 Tauri v2 PC Software), aligning its logo and custom player icons 1:1 with MICA Android and resolving every verified CI/CD blocker—while keeping your **`AWT-SRIRAM/MICA` Android repository 100% untouched**.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> **Android App Untouched (Revoked Any Local Android Edits):** Zero files in this Android workspace will be changed. Every change below applies exclusively to your separate **`AWT-SRIRAM/MICA-2`** repository.

- **Confirmed Decision 1 — Strict Repo Separation:** `AWT-SRIRAM/MICA` stays pure Android (Kotlin/Gradle); `AWT-SRIRAM/MICA-2` owns Web PWA + Cloudflare Gateway + Windows 10/11 Desktop.
- **Confirmed Decision 2 — Official Brand & Icon Parity:** Replace `MICA-2`'s placeholder flat SVG "M" with MICA Android's official **Crystal Glass Prism "M" logo** across Web favicons, PWA icons, sidebar branding, and Windows `.ico` / taskbar assets, and mirror MICA Android's exact custom player icons (lyrics, queue, shuffle dice, loop, sleep moon, prev/next, download, share, cast, captions, HD).
- **Confirmed Decision 3 — Audited `MICA-2` Build Fixes:** Fix the real production issues found in `MICA-2` (switching GitHub Actions from `npm ci` to `npm install`, generating missing Windows Tauri icons, fixing the updater URL from `MICA` to `MICA-2`, and configuring Cloudflare/Tauri secrets).

---

## 1. Master System Flowchart (End-to-End)

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                 AWT-SRIRAM/MICA (ANDROID REPO — UNTOUCHED)                   │
│       Source of Truth for Official Crystal "M" Logo & Custom Icons           │
└────────────────────────────────────┬─────────────────────────────────────────┘
                                     │ One-time Asset Sync (Logo + Vector SVGs)
                                     ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                     AWT-SRIRAM/MICA-2 (UNIFIED MONOREPO)                     │
│                React 19 · TypeScript · Vite · Tailwind CSS v4                │
│                                                                              │
│   ┌──────────────┐  ┌──────────────┐  ┌───────────────┐  ┌───────────────┐   │
│   │ Home & AI    │  │ Search Hub   │  │ Your Library  │  │ Jam Sync      │   │
│   │ Discovery    │  │ (Multi-Src)  │  │ & Playlists   │  │ Rooms         │   │
│   └──────┬───────┘  └──────┬───────┘  └───────┬───────┘  └───────┬───────┘   │
│          └─────────────────┴─────────┬────────┴──────────────────┘           │
│                                      ▼                                       │
│   ┌──────────────────────────────────────────────────────────────────────┐   │
│   │  Persistent Player Dock · 10-Band EQ · Synced Lyrics · 4 Glass Themes│   │
│   │  Settings → AI Access (RFC 6238 Authenticator TOTP Gate)             │   │
│   └──────────────────────────────────┬───────────────────────────────────┘   │
│                                      │ Platform Adapter Detection (isDesktop)│
└──────────────────┬───────────────────┴───────────────────┬───────────────────┘
                   │ WEB BUILD (isDesktop = false)         │ WINDOWS 10/11 BUILD (isDesktop = true)
                   │ Local Video Excluded Completely       │ Native Rust + Tauri v2 + libmpv
                   ▼                                       ▼
┌──────────────────────────────────────┐  ┌────────────────────────────────────┐
│        MICA WEB PLAYER (PWA)         │  │     MICA WINDOWS 10/11 DESKTOP     │
│     Hosted on Cloudflare Pages       │  │    Distributed via GitHub Releases │
├──────────────────────────────────────┤  ├────────────────────────────────────┤
│ ▶ HTML5 / HLS Audio + Web Audio EQ   │  │ ▶ Native libmpv (4K/HDR/MKV/ASS)   │
│ ▶ IndexedDB + Firebase Cloud Sync    │  │ ▶ Local Video Folder Scanner       │
│ ▶ Browser MediaSession Controls      │  │ ▶ SQLite DB + Firebase Cloud Sync  │
│ ▶ Service Worker (Installable PWA)   │  │ ▶ Windows SMTC Keys & System Tray  │
│ ▶ Crystal "M" Favicon & PWA Icons    │  │ ▶ Ad-Blocked WebView2 Shield PiP   │
│                                      │  │ ▶ Crystal "M" .ico + NSIS/MSI App  │
└──────────────────┬───────────────────┘  └──────────────────┬─────────────────┘
                   │ HTTPS / WSS                             │ HTTPS / WSS
                   └────────────────────┬────────────────────┘
                                        ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│              CLOUDFLARE WORKER GATEWAY ("mica-gateway")                      │
├───────────────────────────────────────┬──────────────────────────────────────┤
│ Music & Subtitle Proxy                │ AI Gate & Real-Time Jam Sync         │
│ ▶ JioSaavn Primary                    │ ▶ /api/ai/unlock & /lock (TOTP)      │
│ ▶ YouTube Music & iTunes Fallback     │ ▶ /api/ai/recommend (gemini-4-hydr.) │
│ ▶ OpenSubtitles Lookup (Desktop Only) │ ▶ /api/ai/transcribe & /translate    │
│ ▶ Edge CORS & Stream Caching          │ ▶ Durable Object: JamSyncRoom (WSS)  │
└───────────────────────────────────────┴──────────────────────────────────────┘
```

---

## 2. Core Feature Execution Flowcharts

### A. Music Search, Playback & 10-Band EQ Flow (Web & Windows)

```text
[User searches or taps a song]
              │
              ▼
[Frontend calls /api/music/search or /resolve]
              │
              ▼
┌─── Cloudflare Worker Music Gateway ───────────────────────────┐
│  1. Query JioSaavn (Direct high-bitrate audio + clean art)    │
│           │                                                   │
│     Found?├── YES ──▶ Return normalized track + stream URL    │
│           │                                                   │
│           ▼ NO                                                │
│  2. Fallback to YouTube Music / iTunes catalog & resolver     │
└─────────────────────────────────────────┬─────────────────────┘
                                          ▼
[Playback Store updates Active Track + Queue + Synced Lyrics]
              │
              ├──▶ Web: HTML5 Audio ──▶ Web Audio 10-Band BiquadFilter EQ ──▶ Speakers
              │                         + Browser MediaSession Lock-Screen Controls
              │
              └──▶ PC:  Tauri IPC ──▶ libmpv / Audio DSP + Windows SMTC Media Keys
```

### B. Settings → AI Access (TOTP Gate) & Gemini Flow

```text
[App Starts] ──▶ AI Access State = LOCKED (Default, mirrors Android AiAccessGate)
                        │
                        ▼
[User opens Settings → AI Access]
        │
        ├── Env Secret NOT Set (Preview) ──▶ Show One-Time QR Setup for Authenticator
        │
        └── Env Secret Set (Production)  ──▶ Show 6/8-Digit Authenticator Code Input
                                                    │
                                                    ▼
                                     POST /api/ai/unlock { code }
                                                    │
                                                    ▼
                              [Server verifies RFC 6238 TOTP (±2 step skew)]
                                     │                             │
                                  INVALID                        VALID
                                     │                             │
                                     ▼                             ▼
                          Inline Error Message        Set HttpOnly Session Cookie
                                                      (Web) or Encrypted Token (PC)
                                                                   │
                                                                   ▼
                                           Unlock Gemini Recommendations,
                                           Subtitle Translation & Auto-Subtitles
                                           (Zero API Key Inputs in UI; Lock Anytime)
```

### C. Cross-Platform Jam Sync Flow (Android ↔ Browser ↔ Windows)

```text
[Host taps "Start Jam"] ──▶ Opens WSS /ws/jam ──▶ Cloudflare Durable Object
                                                  creates 6-char Room Code
                                                            │
[Listeners enter Room Code or Link] ────────────────────────┘
              │
              ▼
[Durable Object broadcasts authoritative state delta:]
{ track, isPlaying, anchorPositionMs, serverTimestampMs, listenerCount }
              │
              ▼
[Client computes drift = |localPos - expectedPos|]
        ├── drift <= 250ms ──▶ Smooth playback continues untouched
        └── drift >  250ms ──▶ Guarded seek (isRemoteSync = true, prevents loops)
```

### D. Windows 10/11 Local Cinema & Shield PiP Flow (Desktop Only)

```text
[User drops MKV/MP4/HEVC or picks Local Folder in Windows Sidebar]
              │
              ▼
[Rust Folder Scanner indexes metadata + resume timestamp into local SQLite]
              │
              ▼
[Tauri IPC invokes native libmpv (D3D11/DXVA2 Hardware Decode + libass)]
              │
              ├──▶ Audio Track / Subtitle Switcher (AC3/EAC3/DTS · Embedded ASS/SRT)
              ├──▶ Online Subtitle Search (/api/subtitles/search via OpenSubtitles)
              └──▶ AI Auto-Subtitles (when AI Access Unlocked → gemini-3.5-transcribe)

[User opens Shield Browser] ──▶ Ad-Blocked Isolated WebView2 Window
                                         │
                             Clicks "Pop Out PiP"
                                         │
                                         ▼
                        Frameless Always-on-Top Native Mini Window
```

---

## 3. Brand Asset Unification Plan (Exact Match to MICA Android)

```text
[Source: AWT-SRIRAM/MICA (Public Android Repo)]
   │
   ├── High-Res Crystal Glass Prism "M" Logo PNG
   │     ├──▶ Web Header / Sidebar Logo Component
   │     ├──▶ Browser Favicon + Apple Touch Icon (180×180 PNG)
   │     ├──▶ PWA Icons: 192×192, 512×512 (any), 512×512 (maskable with 15% safe margin)
   │     └──▶ Windows Tauri Bundle Icons (icon.ico, 32×32, 128×128, 128×128@2x, icon.png)
   │
   └── Custom Android Vector Player Icons (12 Exact SVG Conversions)
         ├──▶ Transport: Previous, Next, Shuffle Dice, Loop Exchange
         ├──▶ Controls:  Synced Lyrics, Queue, Sleep Timer Moon, Cast
         └──▶ Utility:   Download, Share, Captions (CC), HD Badge
```

---

## 4. Audited Implementation & CI/CD Fix Roadmap for `MICA-2`

These are the **exact verified issues** inspected directly in `AWT-SRIRAM/MICA-2`, ordered from highest priority to launch:

1. **Fix GitHub Actions Dependency Install (Unblocks Cloudflare & Windows Builds):**
   - *Cause Found:* Both GitHub Actions workflows run `cache: npm` and `npm ci`, which fail immediately because `MICA-2` uses `bun.lock` instead of `package-lock.json`.
   - *Implementation:* Remove `cache: npm` and replace `npm ci` with `npm install` in both the Cloudflare deploy workflow and the Windows release workflow.
2. **Sync Official Crystal "M" Logo & Custom Android Player Icons:**
   - *Cause Found:* `MICA-2` currently renders a flat two-line SVG placeholder logo and is missing the Windows Tauri icons folder entirely.
   - *Implementation:* Fetch the official Crystal Glass Prism "M" PNG and all 12 custom Android vector drawables from `AWT-SRIRAM/MICA`, generate all Web PWA + Windows `.ico`/PNG icon sizes, wire `bundle.icon` in Tauri config, and swap Player Dock controls to the exact React SVG icon set.
3. **Fix Windows Tauri Updater Configuration:**
   - *Cause Found:* Tauri's updater endpoint currently points to `AWT-SRIRAM/MICA` (your Android repo) instead of `AWT-SRIRAM/MICA-2`, and `pubkey` is still a placeholder string.
   - *Implementation:* Point the updater endpoint to `https://github.com/AWT-SRIRAM/MICA-2/releases/latest/download/latest.json`, and either generate a real Tauri Ed25519 signing keypair (saving the private key in GitHub Secrets as `TAURI_SIGNING_PRIVATE_KEY`) or temporarily disable `createUpdaterArtifacts` until you're ready to sign auto-updates.
4. **Configure Production Secrets & Launch Both Pipelines:**
   - **GitHub Repository Secrets (`MICA-2`):** `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and (when enabling auto-updates) `TAURI_SIGNING_PRIVATE_KEY` + `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
   - **Cloudflare Worker Secrets (`mica-gateway`):** `GEMINI_API_KEY`, `MICA_AI_TOTP_SECRET` (same secret as your Android Authenticator app), `MICA_SESSION_SECRET`, and optional `OPENSUBTITLES_API_KEY`.
   - **Deploy Triggers:** Pushing to `main` deploys the live Web Player PWA (`mica-web.pages.dev`) + Cloudflare Worker; pushing a tag (e.g., `v1.0.0`) or manually triggering the Windows workflow builds and publishes the signed Windows 10/11 `.exe` and `.msi` installers on GitHub Releases.
