# MICA PC Changelog

Simple, easy-to-read release notes for the MICA Windows Desktop (`mica-desktop`) application.

## v1.2.41
- Fixed the black box flash and lingering cutout on video player menus (*Subtitles*, *Sound*, *3-Dots*)
- Stopped the video frame from slicing the top back pill and bottom player bar during fade-out
- Redesigned the **`← MICA`** back button into a single sleek, full-pill button with smooth hover and press feedback

## v1.2.40
- Fixed clipped borders and snapping when opening video player menus (*Subtitles*, *Sound*, *3-Dots*)
- Fixed two video player menus overlapping when switching directly between them
- Upgraded *Subtitles*, *Sound*, and *3-Dots* menus with smooth elastic spring animations and hover slides

## v1.2.39
- Much smoother 60 FPS animations by removing heavy menu blur and extra GPU layers
- Added bouncy spring open animations and hover slide feedback on 3-dots menus
- Added staggered section entrance animations when switching tabs
- Added spring tilt and press animations on sidebar icons and buttons

## v1.2.38
- Smoother mini-player progress bar updates
- Blocked social media, *Feelings Pop Songs*, *Tamil Love Vibes*, and *Pop Remix* collage covers

## v1.2.37
- Smoother video playback with less timeline stutter
- Removed heavy background blur on video, sidebar, and dock for higher FPS
- Cleaner fade edge on mood pills and better floating button spacing
- Adjusted right-panel cover size so playback controls fit cleanly at smaller window heights

## v1.2.36
- Fixed color scatter around the video player back arrow and overlays
- Smoother spring animations on the toast, volume, Subtitles, and 3-dots menus
- Fixed the *Add to playlist* popup hiding behind song rows
- Boosted Expanded Music Player smoothness and fixed duplicate key warnings
- Blocked *Romantic Hits*, *Blockbuster Hits/Pongal*, and *World Music Day* covers

## v1.2.35
- Better YouTube Music movie poster covers
- Blocked *romantic melody* and *violin/instrumental cover* thumbnails
- Smoother scrolling in long song lists

## v1.2.34
- Much smoother animations and less lag across pages, menus, and the video player
- Faster tab switches with sharper text on Windows scaling

## v1.2.33
- Smooth spring open and close animations on video player menus
- Added subtle depth zoom to page transitions

## v1.2.32
- Fixed scrolling down in Local Videos
- Smoother gliding sidebar and page transitions
- Fixed renamed playlists showing up twice
- Added gradient border ring to the favicon

## v1.2.31
- Smoother animations on Windows

## v1.2.30
- Better official song cover matching

## v1.2.29
- Added gradient border ring to the Windows app icon
- Fixed shaking timeline timestamps and smoother video controls

## v1.2.28
- Smoother fullscreen enter/exit transitions
- Upgraded Liquid Glass look and menu animations
- Fixed hover timestamp hiding behind the video
- Settings now always shows the real app version

## v1.2.27
- Separate libraries for each sync username
- Added animations to video player menus and buttons
- Added gradient border ring to the MICA logo

## v1.2.26
- New Apple-style Liquid Glass theme
- Smoother tab, sidebar, menu, and button animations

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
