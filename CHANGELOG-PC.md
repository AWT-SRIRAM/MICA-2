# MICA PC Changelog

Simple, easy-to-read release notes for the MICA Windows Desktop (`mica-desktop`) application.

## v1.2.31
- **Smoother PC Animations**: Added WebView2 GPU rasterization, zero-copy video, and background-throttling disable flags (`additionalBrowserArgs`) to match Web smoothness on Windows

## v1.2.30
- **Categorized Compilation Cover Filters**: Added strict & title-guarded compilation regexes (decade/retro, anthologies, charts/seasonal, format collages) plus automatic mismatched `From "Movie"` cover replacement

## v1.2.29
- **Framed App Icons**: Added the `#7DD3FC → #818CF8 → #F43F5E` gradient border ring to Windows `.exe`/taskbar icons (`icon.ico` + PNGs)
- **Zero-Shake Timeline & 60 FPS Video**: Locked timestamp widths with `tabular-nums`, switched seek fill to GPU `scaleX`, removed expensive blur/`borderRadius` keyframes, and lowered live-video glass blur

## v1.2.28
- **Smart OST Cover Matching**: Matches movie name (`From "X"`), single title, oldest release year, and filters `love-anthems`, `certified-bangers`, `this-is-`, `tamil-classic`, `romantic-songs`, `for-you`, `always-with-`, and `relax-is-here` compilations
- **FLIP Fullscreen Transitions**: Smooth GPU `translate3d` + `scale` enter/exit animations for PC cinema fullscreen (with pre-collapse and settle spring)
- **Liquid Glass & Motion System**: Added `micaMotion.ts` spring presets, `.mica-liquid-glass`, `.mica-ios26-glass`, blur-to-sharp 3-dot bloom, and `<MotionConfig reducedMotion="user">`
- **Hover Timestamp & Version Fixes**: Lifted timeline hover timestamp above the video layer (`z-50` + `overflow-visible`) and replaced hardcoded `v1.2.4` fallback with live `package.json` version

## v1.2.27
- **Separate Libraries per Username**: Switching sync usernames now loads only that account's songs instead of merging the previous username's library into it
- **Better Movie OST Covers**: Penalized `on-repeat`, `Think Indie`, `patriotic`, and regional compilation albums/URLs so official movie covers win
- **Cinema Popover Animations**: Added blooming open animations and spring press feedback to Subtitles/Audio, Volume, Fullscreen, PiP, and 3-dots popovers
- **Framed Logo**: Added the `#7DD3FC → #818CF8 → #F43F5E` intro gradient border ring to the MICA logo

## v1.2.26
- **Liquid Glass (iOS) Theme**: Replaced White Liquid Glass with a cleaner Apple-style `#F2F2F7` Liquid Glass theme, soft shadows, hairline borders, and `#007AFF` accent
- **Smoother Motion**: Added GPU-smooth tab transitions, rotating Settings gear, spring-animated left sidebar indicator, row glide, blooming 3-dot menus, and Play/Pause icon bounce

## v1.2.25
- **Cleaner Titles & Art**: Stripped `(From "...")` movie tags, preferred official movie OST covers, and repaired missing history thumbnails
- **Better Dock & Mobile Layout**: Rounded-rectangle dock matching Android, hidden chip scrollbars, and fixed Queue/Lyrics bottom sheet behavior

## v1.2.24
- **Crossfade & Matching**: Added 3-second equal-power crossfade, karaoke/cover filter on JioSaavn search, faster 140 ms search suggestions, and matching Search category redirects

## v1.2.23
- **Cloud Subtitles**: Routed `SRM Auto-Transcribe` to `SRM Cloud v1.0` with clean audio extraction and subtitle polish

## v1.2.22
- **Audio & UI Polish**: Added 48 kHz DSP (`-14 LUFS`, 3-band EQ, soft limiter), smoother Settings dropdowns, and fixed PC PiP minimum size

## v1.2.21
- **Subtitle Timing**: Fixed rapid word flashing and improved speech onset alignment

## v1.2.20
- **Desktop Player Controls**: Improved Liquid Glass dock, resolution/aspect/PiP fixes, and subtitle timing cleanup

## v1.2.19
- **Cleaner Audio**: Added transparent peak limiter and improved speech timing for subtitles

## v1.2.18
- **Upgraded Local Video Transcribe**: Added FFmpeg `highpass=f=80` + `loudnorm` acoustic preprocessing, repetition-loop and outro hallucination filtering, `0.55s` pause / `5.5s` max cue segmentation, language-aware line limits (`36` / `34` Tamil / `18` CJK), zero-drift `offset = 0.0` timing, and `1920x1080` `.ass` export
- **Tamil Search & Synced Lyrics**: Prioritized Tamil tracks in `/api/music/search` and parsed real `[mm:ss.xx]` LRCLIB timestamps matched by track duration

## v1.2.17
- **Sync Reliability & Zero Duplicates**: Added an `applyCloudSnapshot` mutex, idempotent favorite writes (`putFavoriteTrack` / `deleteFavoriteTrack`), stripped base-title deduplication inside playlists, and fresh-IDB Force Sync

## v1.2.16
- **Spotify-Grade Audio Headroom**: Added `-1.5 dB` preamp headroom + `-1.0 dBTP` soft-knee `DynamicsCompressor` peak limiter in `MicaAudioEngine`, plus clean `1.0x` playback with time-stretch disabled
- **Cross-Device Sync Parity & Speed**: Added CORS `If-None-Match` / `ETag` support, `libraryReady` boot gating, single-transaction IndexedDB bulk writes, stripped base-title dedup, playlist deletion tombstones, and a live `Sync` button in **Your Library**
- **Playlists & Discovery**: Added WhatsApp-style **All / Songs / Playlists** filter chips with in-search playlist song viewer, expanded Home chips to 25+ personalized Tamil songs & 32 playlists, and improved artwork/duration backfill accuracy

## v1.2.15
- **Crisp Rounded Overlay Cutouts**: Updated the native Win32 `SetWindowRgn` cutout pipeline (`CreateRoundRectRgn`) so floating Liquid Glass bars, pills, and popovers over local video have clean rounded edges without square corner notches
- **Persistent Liked Songs Thumbnails**: Saved backfilled artwork URLs to IndexedDB (`updateFavoriteTrack`) so Liked Songs thumbnails persist across refreshes and restarts

## v1.2.14
- **Languages Dropdown in Settings**: Added a collapsible **Languages** dropdown card for **Favorite audio languages** and **Favorite subtitle languages**
- **Tamil-Only Auto-Queue & For You**: Restricted random queue generation and **For You** recommendations strictly to Tamil tracks
- **Cross-Device Sync Reliability**: Prevented empty playlists from overwriting populated cloud playlists, fixed WebSocket/sync dependency loops, and added `artworkUrl` backfill for synced favorites
- **Liquid Glass Video Player**: Enhanced Liquid Glass specular sheen on the floating top pill, bottom dock, and popovers, removed Loop/Shuffle from the local video player, and defaulted to Local Videos

## Earlier Desktop Releases
- **libVLC Hardware-Accelerated Playback**: Switched primary local video playback to `libVLC` with Win32 child HWND region cutouts (`CreateRoundRectRgn` / `SetWindowRgn`), monochrome player icons, and interactive volume control
- **Cross-Device Library Sync**: Username-based SQLite Durable Object sync for Liked Songs, Playlists, and Recently Played across PC, Web, and Android
