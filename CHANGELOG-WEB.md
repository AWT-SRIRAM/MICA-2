# MICA Web Changelog

Simple, easy-to-read release notes for the MICA Web application (`https://mica-gateway.tgbsri2006.workers.dev`).

## v1.2.30
- **Categorized Compilation Cover Filters**: Added strict & title-guarded compilation regexes (decade/retro, anthologies, charts/seasonal, format collages) plus automatic mismatched `From "Movie"` cover replacement

## v1.2.29
- **Framed PWA Icons**: Added the `#7DD3FC → #818CF8 → #F43F5E` gradient border ring to Web/PWA & Apple touch icons
- **Zero-Shake Timeline & 60 FPS Video**: Locked timestamp widths with `tabular-nums`, switched seek fill to GPU `scaleX`, removed expensive blur/`borderRadius` keyframes, and lowered live-video glass blur

## v1.2.28
- **Smart OST Cover Matching**: Matches movie name (`From "X"`), single title, oldest release year, and filters `love-anthems`, `certified-bangers`, `this-is-`, `tamil-classic`, `romantic-songs`, `for-you`, `always-with-`, and `relax-is-here` compilations
- **FLIP Fullscreen Transitions**: Smooth GPU `translate3d` + `scale` enter/exit animations for cinema fullscreen
- **Liquid Glass & Motion System**: Added `micaMotion.ts` spring presets, `.mica-liquid-glass`, `.mica-ios26-glass`, blur-to-sharp 3-dot bloom, and `<MotionConfig reducedMotion="user">`
- **Hover Timestamp & Version Fixes**: Fixed timeline hover timestamp clipping above video and injected live `package.json` version

## v1.2.27
- **Automatic Movie OST Covers**: Automatically replaces compilation-collage covers (*Tamil on Repeat*, *Patriotic*, *Love Notes*, *The Indie Isai*) with official OST / single covers (max 3 concurrent lookups + negative cache)
- **Separate Libraries per Username**: Switching sync usernames now loads only that account's songs instead of merging the previous username's library into it
- **Better Movie OST Covers**: Penalized `on-repeat`, `Think Indie`, `patriotic`, and regional compilation albums/URLs so official movie covers win
- **Framed Logo**: Added the `#7DD3FC → #818CF8 → #F43F5E` intro gradient border ring to the MICA logo

## v1.2.26
- **Liquid Glass (iOS) Theme**: Upgraded White Liquid Glass to a cleaner Apple-style `#F2F2F7` Liquid Glass theme, soft shadows, hairline borders, and `#007AFF` accent
- **Smoother Motion**: Added GPU-smooth tab transitions, rotating Settings gear, spring-animated left sidebar indicator, row glide, blooming 3-dot menus, and Play/Pause icon bounce
- **Unmute Pill**: Added a clear "Tap here to unmute audio" button inside Now Playing for muted browser autoplay links

## v1.2.25
- **Queue & Lyrics Sheet**: Queue and Lyrics now open as rounded bottom sheets without closing the Now Playing screen
- **Better Covers & Titles**: Stripped `(From "...")` movie tags, preferred official movie OST covers, fixed missing Top 50 / history thumbnails, and matched Android's rounded dock
- **Cleaner Layout**: Hidden chip scrollbars and auto-scrolled to content when opening MICA Jam

## v1.2.24
- **Crossfade & Search**: Added 3-second equal-power crossfade, karaoke/cover filter on JioSaavn search, faster 140 ms search suggestions, and scroll-to-top on tab switch

## v1.2.23
- **Cloud Subtitles**: Connected subtitle extraction to `SRM Cloud v1.0` with cleaner timing and formatting

## v1.2.22
- **Audio & UI Polish**: Added 48 kHz DSP (`-14 LUFS`, 3-band EQ, soft limiter) and smoother Settings dropdowns

## v1.2.21
- **Subtitle Timing**: Fixed rapid word flashing and improved speech onset alignment

## v1.2.20
- **Player Polish**: Improved Liquid Glass dock and subtitle timing cleanup

## v1.2.19
- **Cleaner Audio**: Added transparent peak limiter and improved speech timing

## v1.2.18
- **Tamil Search & Lyrics**: Prioritized Tamil tracks in search and synced real timestamps from LRCLIB
- **Sync Safety**: Protected cloud sync against accidental bulk-wipes and added stale-asset recovery for mobile web

## v1.2.17
- **Sync Reliability**: Added favorite write safety, duplicate removal in playlists, and cleaner Force Sync

## v1.2.16
- **Spotify-Grade Audio Headroom**: Added `-1.5 dB` preamp headroom + `-1.0 dBTP` soft-knee `DynamicsCompressor` peak limiter and clean `1.0x` playback in `MicaAudioEngine`
- **Cross-Device Sync Parity & Speed**: Enabled `If-None-Match` / `ETag` CORS headers, `libraryReady` boot gating, single-transaction IndexedDB bulk writes, stripped base-title dedup, playlist deletion tombstones, and automatic hydration for empty synced playlists
- **25+ Personalized Songs & 32 Playlists**: Every Home chip recommends 25+ personalized Tamil tracks, **Playlists** shows 32 Tamil playlists with unique covers, and **Search** includes **All / Songs / Playlists** filter chips with an in-search playlist viewer
- **Clean Mobile Library & Auto-Scroll**: Removed count/username clutter in **Your Library**, and tapping **Liked Songs** smoothly scrolls straight to the track list

## v1.2.15
- **Persistent Liked Songs Thumbnails**: Backfilled missing `artworkUrl` metadata via `/api/music/search` and persisted it to IndexedDB so Liked Songs thumbnails load reliably across page reloads
- **Fixed Cloud Sync Loop**: Fixed the React WebSocket/sync dependency cycle in `MicaContext` so `Link / Switch` and `Sync Now` complete cleanly without getting stuck on `Syncing…` or triggering reconnect loops
- **Strictly Tamil For You & Auto-Queue**: Hardened `isStrictlyTamilTrack` and **For You** filtering so non-Tamil/Bollywood mashup tracks are excluded

## v1.2.14
- **Languages Dropdown in Settings**: Added a collapsible **Languages** dropdown card for **Favorite audio languages** and **Favorite subtitle languages**
- **Playlist Sync & Live Mirrors**: Preserved populated cloud playlists in `UserSyncStore` `/merge`, added live `/api/music/playlists` search when filtering inside Playlists, and added `jiosaavn-api-privatecvc2` playlist mirrors
- **Swipe Track Animation & Liquid Glass**: Added horizontal swipe track transition animations and Liquid Glass styling without thumbnail breathe effects
- **SQLite Durable Objects Sync**: Migrated `/sync/` into `mica-gateway` SQLite-backed Durable Objects (`UserSyncStore`) with username-only cross-device sync
