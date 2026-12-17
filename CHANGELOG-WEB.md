# MICA Web Changelog

Simple, easy-to-read release notes for the MICA Web application (`https://mica-gateway.tgbsri2006.workers.dev`).

## v1.2.15
- **Persistent Liked Songs Thumbnails**: Backfilled missing `artworkUrl` metadata via `/api/music/search` and persisted it to IndexedDB so Liked Songs thumbnails load reliably across page reloads
- **Fixed Cloud Sync Loop**: Fixed the React WebSocket/sync dependency cycle in `MicaContext` so `Link / Switch` and `Sync Now` complete cleanly without getting stuck on `Syncing…` or triggering reconnect loops
- **Strictly Tamil For You & Auto-Queue**: Hardened `isStrictlyTamilTrack` and **For You** filtering so non-Tamil/Bollywood mashup tracks are excluded

## v1.2.14
- **Languages Dropdown in Settings**: Added a collapsible **Languages** dropdown card for **Favorite audio languages** and **Favorite subtitle languages**
- **Playlist Sync & Live Mirrors**: Preserved populated cloud playlists in `UserSyncStore` `/merge`, added live `/api/music/playlists` search when filtering inside Playlists, and added `jiosaavn-api-privatecvc2` playlist mirrors
- **Swipe Track Animation & Liquid Glass**: Added horizontal swipe track transition animations and Liquid Glass styling without thumbnail breathe effects
- **SQLite Durable Objects Sync**: Migrated `/sync/` into `mica-gateway` SQLite-backed Durable Objects (`UserSyncStore`) with username-only cross-device sync
