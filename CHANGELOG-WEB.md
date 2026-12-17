# MICA Web Changelog

Simple, easy-to-read release notes for the MICA Web application (`https://mica-gateway.tgbsri2006.workers.dev`).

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
