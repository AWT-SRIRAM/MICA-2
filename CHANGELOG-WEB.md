# MICA Web Changelog

Simple, easy-to-read release notes for the MICA Web application (`https://mica-gateway.tgbsri2006.workers.dev`).

## v1.2.41
- Redesigned the **`← MICA`** back button into a single sleek, full-pill button with smooth hover and press feedback

## v1.2.40
- Fixed video player menus overlapping when switching directly between them
- Upgraded *Subtitles*, *Sound*, and *3-Dots* menus with smooth elastic spring animations

## v1.2.39
- Much smoother animations by removing heavy menu blur and extra GPU layers
- Added bouncy spring open animations and hover feedback on menus, sections, and buttons

## v1.2.38
- Smoother mini-player progress bar updates
- Blocked social media, *Feelings Pop Songs*, *Tamil Love Vibes*, and *Pop Remix* collage covers

## v1.2.37
- Cleaner fade edge on mood pills and better floating button spacing
- Adjusted right-panel cover size so playback controls fit cleanly at smaller window heights

## v1.2.36
- Fixed the *Add to playlist* popup hiding behind song rows
- Boosted Expanded Music Player smoothness and fixed duplicate key warnings
- Blocked *Romantic Hits*, *Blockbuster Hits/Pongal*, and *World Music Day* covers

## v1.2.35
- Better YouTube Music movie poster covers
- Blocked *romantic melody* and *violin/instrumental cover* thumbnails
- Smoother scrolling in long song lists

## v1.2.34
- Much smoother animations and less lag across pages and menus
- Faster tab switches

## v1.2.33
- Added subtle depth zoom to page transitions

## v1.2.32
- Smoother gliding sidebar and page transitions
- Fixed renamed playlists showing up twice
- Added gradient border ring to the browser tab icon

## v1.2.30
- Better official song cover matching

## v1.2.29
- Added gradient border ring to the Web/PWA app icon
- Fixed shaking timeline timestamps and smoother video controls

## v1.2.28
- Smoother fullscreen transitions
- Upgraded Liquid Glass look and menu animations
- Fixed hover timestamp and version display

## v1.2.27
- Auto-replaces playlist collage covers with official song art
- Separate libraries for each sync username
- Added gradient border ring to the MICA logo

## v1.2.26
- New Apple-style Liquid Glass theme
- Smoother tab, sidebar, menu, and button animations
- Added "Tap to unmute" button for muted shared links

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
