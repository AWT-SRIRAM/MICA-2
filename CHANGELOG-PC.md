# MICA PC Changelog

Simple, easy-to-read release notes for the MICA Windows Desktop (`mica-desktop`) application.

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
