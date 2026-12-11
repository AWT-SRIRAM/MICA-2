import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { AiDiscoverySection } from '../src/shared/types.js';
import { unifiedMusicSearch } from './musicGateway.js';

const DISCOVERY_MODELS = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'] as const;

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add it in Settings -> Secrets to enable AI Discovery.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function generateAiMusicDiscovery(params: {
  language: string;
  mood: string;
  recentTracks: Array<{ title: string; artist: string }>;
}): Promise<AiDiscoverySection> {
  const ai = createGeminiClient();
  const language = params.language.trim().slice(0, 40) || 'Tamil';
  const mood = params.mood.trim().slice(0, 60) || 'Late Night Chill';
  const historySummary =
    params.recentTracks.length > 0
      ? params.recentTracks
          .slice(0, 8)
          .map((t) => `${t.title} by ${t.artist}`)
          .join('; ')
      : language.toLowerCase() === 'tamil'
        ? 'Anirudh Ravichander, AR Rahman, Yuvan Shankar Raja, Harris Jayaraj, Santhosh Narayanan'
        : 'None yet';

  const prompt = `Curate 6 real, well-known, streamable ${language} songs for a "${mood}" listening session.
Listener's taste anchors (calibrate to this style without duplicating exact recent titles): ${historySummary}.
Return a short editorial headline, a 1-sentence mood summary, and 6 song picks with exact song title, primary artist, and a concise 1-line listening note.`;

  let rawText = '';
  let lastErr: unknown = null;

  for (const model of DISCOVERY_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction:
            'You are MICA Music Curator. Recommend authentic, real-world songs that exist on JioSaavn, YouTube Music, and Apple Music. Keep copy understated, concise, and editorial.',
          ...(model === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              moodSummary: { type: Type.STRING },
              songs: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    artist: { type: Type.STRING },
                    reason: { type: Type.STRING },
                  },
                  required: ['title', 'artist', 'reason'],
                },
              },
            },
            required: ['headline', 'moodSummary', 'songs'],
          },
        },
      });
      rawText = (response.text ?? '').trim();
      if (rawText) break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (!rawText) {
    throw lastErr instanceof Error ? lastErr : new Error('AI Discovery failed across models.');
  }

  const parsed = JSON.parse(rawText) as {
    headline?: string;
    moodSummary?: string;
    songs?: Array<{ title: string; artist: string; reason: string }>;
  };

  const songs = (parsed.songs || []).slice(0, 6);

  const hydrated = await Promise.all(
    songs.map(async (song) => {
      try {
        const res = await unifiedMusicSearch(`${song.title} ${song.artist}`, 'all', 3);
        return {
          title: song.title,
          artist: song.artist,
          reason: song.reason,
          track: res.tracks[0] || null,
        };
      } catch {
        return {
          title: song.title,
          artist: song.artist,
          reason: song.reason,
          track: null,
        };
      }
    })
  );

  return {
    headline: parsed.headline || `${language} · ${mood}`,
    moodSummary: parsed.moodSummary || `Curated ${language} tracks selected for ${mood.toLowerCase()}.`,
    language,
    mood,
    recommendations: hydrated,
  };
}

export async function translateSubtitlesWithGemini(params: {
  srtContent: string;
  targetLanguage: string;
}): Promise<string> {
  const ai = createGeminiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Translate the following SRT subtitles into natural ${params.targetLanguage}. Preserve exact SRT numbering and timestamps.\n\n${params.srtContent.slice(
      0,
      24000
    )}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });
  return (response.text ?? '').trim();
}

export async function transcribeAudioChunkWithGemini(params: {
  base64Audio: string;
  mimeType: string;
}): Promise<string> {
  const ai = createGeminiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: params.mimeType,
            data: params.base64Audio,
          },
        },
        {
          text: 'Transcribe this audio accurately with SRT-style timestamps.',
        },
      ],
    },
  });
  return (response.text ?? '').trim();
}
