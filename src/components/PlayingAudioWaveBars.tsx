import React from 'react';

interface PlayingAudioWaveBarsProps {
  isPlaying: boolean;
  className?: string;
  height?: number;
}

/**
 * Exact 4-bar animated wave bars ported from MICA Android OnlineMusicScreen.kt
 * (2.5px bar width, 2px gap, staggered 550/680/810/940ms cycles, resting at 25% when paused).
 */
export const PlayingAudioWaveBars: React.FC<PlayingAudioWaveBarsProps> = ({
  isPlaying,
  className = '',
  height = 16,
}) => {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-end gap-[2px] shrink-0 ${className}`}
      style={{ height }}
    >
      <span className={`mica-wave-bar ${isPlaying ? 'mica-wave-bar-1' : 'mica-wave-bar-paused'}`} />
      <span className={`mica-wave-bar ${isPlaying ? 'mica-wave-bar-2' : 'mica-wave-bar-paused'}`} />
      <span className={`mica-wave-bar ${isPlaying ? 'mica-wave-bar-3' : 'mica-wave-bar-paused'}`} />
      <span className={`mica-wave-bar ${isPlaying ? 'mica-wave-bar-4' : 'mica-wave-bar-paused'}`} />
    </span>
  );
};
