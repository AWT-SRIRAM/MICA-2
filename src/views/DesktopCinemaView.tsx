import React, { useCallback, useEffect, useState } from 'react';
import { Film, FolderPlus, HardDrive, Loader2, Play, RefreshCw, X } from 'lucide-react';
import { useMica } from '../context/MicaContext';
import { platformAdapter } from '../platform/adapter';

interface LocalVideoItem {
  id: number;
  path: string;
  title: string;
  folder: string;
  size_bytes: number;
  resume_sec: number;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

export const DesktopCinemaView: React.FC = () => {
  const { notify } = useMica();
  const [folderInput, setFolderInput] = useState('');
  const [videos, setVideos] = useState<LocalVideoItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [activeVideo, setActiveVideo] = useState<LocalVideoItem | null>(null);
  const [activeStreamUrl, setActiveStreamUrl] = useState<string | null>(null);
  const [hwdec, setHwdec] = useState<'d3d11va' | 'dxva2' | 'vulkan' | 'auto-safe'>('d3d11va');

  const refreshVideos = useCallback(async () => {
    if (!platformAdapter.isDesktop) return;
    setLoading(true);
    try {
      const rows = await platformAdapter.invokeDesktop<LocalVideoItem[]>('library_list_videos');
      setVideos(Array.isArray(rows) ? rows : []);
    } catch {
      notify('Unable to list local desktop videos.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void refreshVideos();
  }, [refreshVideos]);

  const handleScanFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = folderInput.trim();
    if (!target || scanning) return;
    setScanning(true);
    try {
      const count = await platformAdapter.invokeDesktop<number>('library_scan_folder', {
        folderPath: target,
      });
      notify(`Indexed ${count} local videos from ${target}.`, 'accent');
      setFolderInput('');
      await refreshVideos();
    } catch {
      notify('Folder not found or inaccessible.', 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleOpenVideo = async (video: LocalVideoItem) => {
    try {
      const res = await platformAdapter.invokeDesktop<{ stream_url?: string }>('mpv_open_media', {
        filePath: video.path,
        config: {
          hwdec,
          vo: 'gpu-next',
          hdr_compute_peak: true,
          sub_ass: true,
          audio_track_id: null,
          subtitle_track_id: null,
        },
      });
      setActiveVideo(video);
      setActiveStreamUrl(res?.stream_url || null);
      notify(`Playing "${video.title}" in MICA Desktop Cinema (${hwdec}).`, 'accent');
    } catch {
      notify(`Unable to open "${video.title}".`, 'error');
    }
  };

  if (!platformAdapter.isDesktop) {
    return null;
  }

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--mica-text)]">
            Local Cinema (PC)
          </h1>
          <p className="text-xs text-[var(--mica-text-secondary)] mt-0.5">
            Hardware-accelerated 4K/HDR local video library · {videos.length} indexed
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={hwdec}
            onChange={(e) =>
              setHwdec(e.target.value as 'd3d11va' | 'dxva2' | 'vulkan' | 'auto-safe')
            }
            className="px-3 py-2 rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border)] text-xs text-[var(--mica-text)]"
          >
            <option value="d3d11va">D3D11VA (Recommended)</option>
            <option value="vulkan">Vulkan</option>
            <option value="dxva2">DXVA2</option>
            <option value="auto-safe">Auto Safe</option>
          </select>
          <button
            type="button"
            onClick={() => void refreshVideos()}
            className="w-9 h-9 rounded-xl border border-[var(--mica-border)] flex items-center justify-center text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
            title="Refresh Library"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <form
        onSubmit={handleScanFolder}
        className="rounded-2xl mica-surface p-4 flex flex-col sm:flex-row gap-3"
      >
        <div className="relative flex-1">
          <HardDrive className="w-4 h-4 text-[var(--mica-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={folderInput}
            onChange={(e) => setFolderInput(e.target.value)}
            placeholder="Paste local folder path (e.g. D:\Movies or C:\Users\You\Videos)"
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[var(--mica-canvas)] border border-[var(--mica-border)] text-xs text-[var(--mica-text)] focus:outline-none focus:border-[var(--mica-accent)]"
          />
        </div>
        <button
          type="submit"
          disabled={scanning || !folderInput.trim()}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--mica-accent)] text-[var(--mica-accent-contrast)] text-xs font-semibold disabled:opacity-50 cursor-pointer"
        >
          {scanning ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <FolderPlus className="w-3.5 h-3.5" />
          )}
          {scanning ? 'Scanning…' : 'Scan Folder'}
        </button>
      </form>

      {activeVideo ? (
        <div className="rounded-2xl mica-surface p-4 border border-[var(--mica-accent)]/40 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[var(--mica-accent-soft)] text-[var(--mica-accent)] flex items-center justify-center shrink-0">
                <Film className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--mica-text)] truncate">
                  Playing: {activeVideo.title}
                </div>
                <div className="text-xs text-[var(--mica-text-secondary)] truncate">
                  {activeVideo.path}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-medium text-[var(--mica-accent)]">
                {hwdec.toUpperCase()}
              </span>
              <button
                type="button"
                onClick={() => {
                  setActiveVideo(null);
                  setActiveStreamUrl(null);
                }}
                aria-label="Close video player"
                className="w-8 h-8 rounded-lg border border-[var(--mica-border)] flex items-center justify-center text-[var(--mica-text-secondary)] hover:text-[var(--mica-text)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          {activeStreamUrl ? (
            <video
              key={activeStreamUrl}
              src={activeStreamUrl}
              controls
              autoPlay
              playsInline
              onError={() => notify(`Unable to decode "${activeVideo.title}" in WebView2.`, 'error')}
              className="w-full max-h-[65vh] rounded-xl bg-black border border-white/10"
            />
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {videos.map((v) => (
          <button
            key={v.id}
            type="button"
            onClick={() => void handleOpenVideo(v)}
            className="rounded-2xl mica-surface p-4 text-left hover:border-[var(--mica-border-strong)] transition-all flex items-center justify-between gap-3 cursor-pointer"
          >
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[var(--mica-text)] truncate">{v.title}</div>
              <div className="text-xs text-[var(--mica-text-secondary)] truncate mt-0.5">
                {v.folder} · {formatBytes(v.size_bytes)}
              </div>
            </div>
            <span className="w-9 h-9 rounded-xl bg-[var(--mica-accent-soft)] text-[var(--mica-accent)] flex items-center justify-center shrink-0">
              <Play className="w-4 h-4 fill-current ml-0.5" />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};
