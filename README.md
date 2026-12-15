<div align="center">
  <img src="public/mica-logo.png" width="112" height="112" alt="MICA" style="border-radius: 24px;" />
  <h1>MICA — Web &amp; Windows PC</h1>
  <h3>ONE APP. EVERY EXPERIENCE.</h3>
  <p><strong>The Universe of Entertainment — Music • 4K libmpv &amp; libVLC Cinema • Kodai 100.5 FM • Brave Shield • Jam Sync</strong></p>
  <p><sub>CREATED BY SRIRAM S</sub></p>

  <p>
    <a href="https://github.com/AWT-SRIRAM/MICA-2/releases/tag/v1.2.4">
      <img src="https://img.shields.io/badge/Windows%20PC-v1.2.4%20(.exe)-F43F5E?style=for-the-badge&logo=windows&logoColor=white" alt="Download Windows PC v1.2.4" />
    </a>
    <a href="https://mica-gateway.tgbsri2006.workers.dev">
      <img src="https://img.shields.io/badge/Launch-Web%20Player-38BDF8?style=for-the-badge" alt="Launch Web Player" />
    </a>
    <a href="https://mica-gateway.tgbsri2006.workers.dev/kodai">
      <img src="https://img.shields.io/badge/Listen-Kodai%20100.5%20FM-00A8FF?style=for-the-badge" alt="Kodai 100.5 FM" />
    </a>
  </p>
</div>

---

## ✨ What's Inside

| Experience | Highlights |
| :--- | :--- |
| 🎬 **Video Cinema (PC)** | Transparent **`libmpv` (`gpu-next`)** behind Liquid Glass HUD + bundled **`libVLC`** fallback, **Allow Videos Folder** with native Windows frame thumbnails, cold & warm **Open With MICA**, dual `.srt`/`.vtt`/`.ass` (`Montserrat`) subtitles, **200% audio boost**, `1.0x`/`1.5x` speed preset, single-instance PiP, true borderless fullscreen, & Windows Mica vibrancy |
| 🎵 **Music Hub** | Spotify-style 3-column layout (**Left Sidebar · Center Workspace · Mobile-Display Right Now-Playing Panel**), Tamil Quick Picks, **Random Tamil Dice**, Stop & Seek controls, bi-directional Video/Music focus lock, & Windows SMTC media keys |
| 📻 **Kodai 100.5 FM & Radio** | Instant 1-tap **[Kodai 100.5 FM](https://mica-gateway.tgbsri2006.workers.dev/kodai)** + 40,000+ live global stations |
| 🛡️ **MICA Shield Browser** | Powered by **Brave `adblock-rust`** (`0.13`) + YouTube cosmetic ad-skipping, 60fps floating PiP, & audio-only background mode |
| 👥 **Library & MICA JAM** | Liked Songs, Playlists with 2×2 artwork mosaics, real-time **Jam Sync** rooms, History, & JSON Library Backup |
| 💎 **Themes, Updates & AI** | **5-Theme Dropdown** (**MICA Rose Default**, **Dark Liquid Glass**, **White Liquid Glass**, **Dark**, **Light**), **One-Click PC App Updater** in Settings, & 6-digit AI Access gate |

---

## 📥 Download & Live Links

| Platform | Version | Details | Link |
| :--- | :--- | :--- | :--- |
| **Windows 10/11 PC** | `v1.2.4` | Zero-setup `.exe` (Bundled `libVLC` Primary + `libmpv` Fallback + Brave `adblock-rust` + `SRM_ONLINE_BOT` Subtitles + Auto-Updater) | [**Download `MICA_1.2.4_x64-setup.exe`**](https://github.com/AWT-SRIRAM/MICA-2/releases/download/v1.2.4/MICA_1.2.4_x64-setup.exe) |
| **Web Player (PWA)** | Live | Desktop & Mobile Browsers | [**Launch Web Player**](https://mica-gateway.tgbsri2006.workers.dev) |
| **Kodai 100.5 FM** | Live | Direct 1-tap Radio Stream | [**Listen Live**](https://mica-gateway.tgbsri2006.workers.dev/kodai) |
| **Android App** | `v1.1.0.18` | Native Kotlin + LibVLC + Liquid Glass | [**AWT-SRIRAM/MICA**](https://github.com/AWT-SRIRAM/MICA) |

---

## 🛠️ Local Development

```bash
npm install
npm run dev      # Starts Web Player + Vite dev server on http://localhost:3000
npm run lint     # TypeScript check (tsc --noEmit)
npm run build    # Production Web PWA build (dist/)
```

For Windows Desktop builds (Rust + Tauri v2):

```bash
npx tauri build --target x86_64-pc-windows-msvc
```

---

## ⚖️ License

**MICA** — Copyright © 2026 **SRIRAM S** ([MIT License](LICENSE))
