import { createReadStream, promises as fs } from "node:fs";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";

import axios from "axios";
import Redis from "ioredis";
import OpenAI from "openai";
import { PrismaClient } from "@prisma/client";
import { getSubtitles } from "youtube-captions-scraper";

import { ApiError, env, logger } from "./config";

type YoutubeThumbnailMap = Record<string, { url: string }>;

export type ImportedVideoSeed = {
  title: string;
  youtubeVideoId: string;
  duration: number;
  orderIndex: number;
};

export type SubtitleSeed = {
  startTime: number;
  endTime: number;
  originalText: string;
  translatedText: string;
};

export type SummaryPayload = {
  summary: string;
  keyPoints: string[];
  takeaways: string[];
};

export type FlashcardPayload = {
  question: string;
  answer: string;
};

export type QuizPayload = {
  question: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
};

declare global {
  // eslint-disable-next-line no-var
  var __smartlearnPrisma__: PrismaClient | undefined;
}

export const prisma =
  global.__smartlearnPrisma__ ??
  new PrismaClient({
    log: env.NODE_ENV === "development" ? ["error", "warn"] : ["error"]
  });

if (env.NODE_ENV !== "production") {
  global.__smartlearnPrisma__ = prisma;
}

export const redis = new Redis(env.REDIS_URL, {
  lazyConnect: true,
  maxRetriesPerRequest: null
});

redis.on("error", (error) => {
  logger.warn({ error }, "Redis connection issue");
});

const aiProvider = env.GROQ_API_KEY ? "groq" : env.OPENAI_API_KEY ? "openai" : "none";
const aiModel = env.GROQ_API_KEY ? env.GROQ_MODEL : env.OPENAI_MODEL;
const transcriptionModel = env.GROQ_API_KEY
  ? env.GROQ_TRANSCRIPTION_MODEL
  : env.OPENAI_TRANSCRIPTION_MODEL;
const openai =
  env.GROQ_API_KEY || env.OPENAI_API_KEY
    ? new OpenAI({
        apiKey: env.GROQ_API_KEY ?? env.OPENAI_API_KEY,
        baseURL: env.GROQ_API_KEY
          ? "https://api.groq.com/openai/v1"
          : env.OPENAI_BASE_URL ?? undefined
      })
    : null;

const youtubeClient = axios.create({
  baseURL: "https://www.googleapis.com/youtube/v3",
  timeout: 15_000
});

const AI_TRANSCRIPT_LIMIT = 12_000;
const REVIEW_INTERVALS = [1, 3, 7, 14];

export const ensureRedisConnection = async () => {
  if (redis.status === "wait" || redis.status === "end") {
    await redis.connect();
  }
};

export const getCachedJson = async <T>(key: string) => {
  try {
    await ensureRedisConnection();
    const raw = await redis.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch (error) {
    logger.warn({ error, key }, "Redis get failed");
    return null;
  }
};

export const setCachedJson = async (key: string, value: unknown, ttlSeconds: number) => {
  try {
    await ensureRedisConnection();
    await redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
  } catch (error) {
    logger.warn({ error, key }, "Redis set failed");
  }
};

export const cacheGetOrSet = async <T>(
  key: string,
  ttlSeconds: number,
  producer: () => Promise<T>
) => {
  const cached = await getCachedJson<T>(key);
  if (cached) {
    return cached;
  }

  const fresh = await producer();
  await setCachedJson(key, fresh, ttlSeconds);
  return fresh;
};

export const parseYoutubeUrl = (value: string) => {
  try {
    const parsed = new URL(value);
    const hostname = parsed.hostname.replace("www.", "");
    const playlistId = parsed.searchParams.get("list") ?? undefined;
    let videoId: string | undefined;

    if (hostname === "youtu.be") {
      videoId = parsed.pathname.replace("/", "") || undefined;
    }

    if (hostname.includes("youtube.com")) {
      videoId =
        parsed.searchParams.get("v") ??
        (parsed.pathname.startsWith("/shorts/") ? parsed.pathname.split("/")[2] : undefined);
    }

    if (playlistId) {
      return {
        kind: "playlist" as const,
        playlistId,
        videoId
      };
    }

    if (videoId) {
      return {
        kind: "video" as const,
        videoId
      };
    }

    throw new ApiError(400, "Unsupported YouTube URL");
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }

    throw new ApiError(400, "Invalid YouTube URL", error);
  }
};

const selectThumbnail = (thumbnails?: YoutubeThumbnailMap | null) => {
  if (!thumbnails) {
    return null;
  }

  return (
    thumbnails.maxres?.url ??
    thumbnails.high?.url ??
    thumbnails.medium?.url ??
    thumbnails.default?.url ??
    null
  );
};

const isoDurationToSeconds = (duration: string) => {
  const parts = duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);

  if (!parts) {
    return 0;
  }

  const [, hours, minutes, seconds] = parts;
  return Number(hours ?? 0) * 3600 + Number(minutes ?? 0) * 60 + Number(seconds ?? 0);
};

const youtubeRequest = async <T>(
  path: string,
  params: Record<string, string | number | undefined>
) => {
  if (!env.YOUTUBE_API_KEY) {
    throw new ApiError(500, "YOUTUBE_API_KEY is not configured");
  }

  const response = await youtubeClient.get<T>(path, {
    params: {
      key: env.YOUTUBE_API_KEY,
      ...params
    }
  });

  return response.data;
};

const chunk = <T>(values: T[], size: number) => {
  const buckets: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    buckets.push(values.slice(index, index + size));
  }
  return buckets;
};

export const fetchVideoMetadata = async (videoId: string) => {
  const payload = await youtubeRequest<{
    items: Array<{
      id: string;
      snippet: { title: string; thumbnails?: YoutubeThumbnailMap };
      contentDetails: { duration: string };
    }>;
  }>("/videos", {
    id: videoId,
    part: "snippet,contentDetails"
  });

  const item = payload.items[0];

  if (!item) {
    throw new ApiError(404, "YouTube video not found");
  }

  return {
    courseTitle: item.snippet.title,
    thumbnail: selectThumbnail(item.snippet.thumbnails),
    videos: [
      {
        title: item.snippet.title,
        youtubeVideoId: item.id,
        duration: isoDurationToSeconds(item.contentDetails.duration),
        orderIndex: 1
      }
    ] satisfies ImportedVideoSeed[]
  };
};

export const fetchPlaylistMetadata = async (playlistId: string) => {
  const playlistPayload = await youtubeRequest<{
    items: Array<{
      snippet: { title: string; thumbnails?: YoutubeThumbnailMap };
    }>;
  }>("/playlists", {
    id: playlistId,
    part: "snippet"
  });

  const playlist = playlistPayload.items[0];

  if (!playlist) {
    throw new ApiError(404, "YouTube playlist not found");
  }

  const playlistItems: Array<{ title: string; youtubeVideoId: string }> = [];
  let pageToken: string | undefined;

  do {
    const page = await youtubeRequest<{
      nextPageToken?: string;
      items: Array<{
        snippet: {
          title: string;
          resourceId?: { videoId?: string };
        };
      }>;
    }>("/playlistItems", {
      playlistId,
      part: "snippet",
      maxResults: 50,
      pageToken
    });

    for (const item of page.items) {
      const videoId = item.snippet.resourceId?.videoId;
      if (!videoId) {
        continue;
      }

      playlistItems.push({
        title: item.snippet.title,
        youtubeVideoId: videoId
      });
    }

    pageToken = page.nextPageToken;
  } while (pageToken);

  const durationMap = new Map<string, number>();
  for (const ids of chunk(
    playlistItems.map((item) => item.youtubeVideoId),
    50
  )) {
    const detailPage = await youtubeRequest<{
      items: Array<{ id: string; contentDetails: { duration: string } }>;
    }>("/videos", {
      id: ids.join(","),
      part: "contentDetails"
    });

    detailPage.items.forEach((item) => {
      durationMap.set(item.id, isoDurationToSeconds(item.contentDetails.duration));
    });
  }

  return {
    courseTitle: playlist.snippet.title,
    thumbnail: selectThumbnail(playlist.snippet.thumbnails),
    videos: playlistItems.map((item, index) => ({
      title: item.title,
      youtubeVideoId: item.youtubeVideoId,
      duration: durationMap.get(item.youtubeVideoId) ?? 0,
      orderIndex: index + 1
    }))
  };
};

export const fetchYoutubeSubtitles = async (youtubeVideoId: string) => {
  try {
    const subtitles = await getSubtitles({
      videoID: youtubeVideoId,
      lang: "en"
    });

    if (!subtitles.length) {
      throw new ApiError(422, "No public subtitles were returned for this video");
    }

    return subtitles.map((item) => {
      const startTime = Number(item.start);
      const duration = Number(item.dur ?? 0);

      return {
        startTime,
        endTime: startTime + duration,
        originalText: item.text.replace(/\s+/g, " ").trim(),
        translatedText: item.text.replace(/\s+/g, " ").trim()
      } satisfies SubtitleSeed;
    });
  } catch (error) {
    throw new ApiError(422, "Unable to fetch subtitles for this video", error);
  }
};

type TranscriptionPayload = {
  text?: string;
  segments?: Array<{
    start: number;
    end: number;
    text: string;
  }>;
  words?: Array<{
    start: number;
    end: number;
    word: string;
  }>;
};

const normalizeSegmentText = (value: string) => value.replace(/\s+/g, " ").trim();

const normalizeTranscriptionPayload = (payload: TranscriptionPayload) => {
  if (payload.segments?.length) {
    return payload.segments
      .map((segment) => ({
        startTime: Number(segment.start ?? 0),
        endTime: Number(segment.end ?? segment.start ?? 0),
        originalText: normalizeSegmentText(segment.text ?? ""),
        translatedText: normalizeSegmentText(segment.text ?? "")
      }))
      .filter((segment) => segment.originalText);
  }

  if (payload.words?.length) {
    const grouped: SubtitleSeed[] = [];

    for (let index = 0; index < payload.words.length; index += 10) {
      const slice = payload.words.slice(index, index + 10);
      const originalText = normalizeSegmentText(slice.map((word) => word.word).join(" "));

      if (!originalText) {
        continue;
      }

      grouped.push({
        startTime: Number(slice[0]?.start ?? 0),
        endTime: Number(slice.at(-1)?.end ?? slice[0]?.end ?? 0),
        originalText,
        translatedText: originalText
      });
    }

    return grouped;
  }

  const text = normalizeSegmentText(payload.text ?? "");
  if (!text) {
    return [];
  }

  return [
    {
      startTime: 0,
      endTime: 0,
      originalText: text,
      translatedText: text
    }
  ] satisfies SubtitleSeed[];
};

const downloadYoutubeAudio = async (youtubeVideoId: string) => {
  const targetTemplate = join(tmpdir(), `smartlearn-${youtubeVideoId}-${Date.now()}.%(ext)s`);

  return new Promise<string>((resolve, reject) => {
    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    const child = spawn("yt-dlp", [
      "--no-playlist",
      "--no-warnings",
      "--print",
      "after_move:filepath",
      "-f",
      "wa/bestaudio[abr<=96]/bestaudio",
      "-o",
      targetTemplate,
      `https://www.youtube.com/watch?v=${youtubeVideoId}`
    ]);

    child.stdout.on("data", (chunk) => {
      stdoutChunks.push(chunk.toString());
    });

    child.stderr.on("data", (chunk) => {
      stderrChunks.push(chunk.toString());
    });

    child.on("error", (error) => {
      reject(new ApiError(503, "yt-dlp is not available in the runtime container", error));
    });

    child.on("close", (code) => {
      if (code === 0) {
        const path = stdoutChunks.join("").trim().split(/\r?\n/).at(-1)?.trim();
        if (!path) {
          reject(new ApiError(422, "yt-dlp did not report a downloaded audio path"));
          return;
        }

        resolve(path);
        return;
      }

      reject(
        new ApiError(
          422,
          "Unable to download YouTube audio for transcription",
          stderrChunks.join("").trim()
        )
      );
    });
  });
};

const transcribeWithUploadedAudio = async (audioPath: string) => {
  if (!openai) {
    throw new ApiError(503, "AI speech transcription is not configured");
  }

  if (env.GROQ_API_KEY) {
    const fileBuffer = await fs.readFile(audioPath);
    const fileName = audioPath.split(/[\\/]/).at(-1) ?? "audio.m4a";
    const form = new FormData();

    form.append("file", new Blob([fileBuffer]), fileName);
    form.append("model", env.GROQ_TRANSCRIPTION_MODEL);
    form.append("language", "en");
    form.append("response_format", "verbose_json");
    form.append("timestamp_granularities[]", "segment");

    const response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GROQ_API_KEY}`
      },
      body: form
    });

    if (!response.ok) {
      throw new ApiError(502, "Groq speech transcription failed", await response.text());
    }

    return (await response.json()) as TranscriptionPayload;
  }

  const audioStream = createReadStream(audioPath);

  try {
    const response = await openai.audio.transcriptions.create({
      file: audioStream,
      model: transcriptionModel,
      language: "en",
      response_format: "verbose_json",
      timestamp_granularities: ["segment"]
    });

    return response as TranscriptionPayload;
  } finally {
    audioStream.destroy();
  }
};

export const transcribeYoutubeAudio = async (youtubeVideoId: string) => {
  const audioPath = await downloadYoutubeAudio(youtubeVideoId);

  try {
    const payload = await transcribeWithUploadedAudio(audioPath);
    const subtitles = normalizeTranscriptionPayload(payload);

    if (!subtitles.length) {
      throw new ApiError(422, "Speech transcription returned no subtitle segments");
    }

    return subtitles;
  } finally {
    await fs.rm(audioPath, { force: true }).catch(() => undefined);
  }
};

const buildTranscriptText = (segments: Array<{ startTime: number; originalText: string }>) => {
  const transcript = segments
    .map((segment) => `[${formatSeconds(segment.startTime)}] ${segment.originalText}`)
    .join("\n");

  return transcript.slice(0, AI_TRANSCRIPT_LIMIT);
};

const createJsonCompletion = async <T>({
  systemPrompt,
  userPrompt,
  fallback
}: {
  systemPrompt: string;
  userPrompt: string;
  fallback: T;
}): Promise<T> => {
  if (!openai) {
    return fallback;
  }

  try {
    const response = await openai.chat.completions.create({
      model: aiModel,
      temperature: 0.3,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: systemPrompt
        },
        {
          role: "user",
          content: userPrompt
        }
      ]
    });

    const content = response.choices[0]?.message?.content;
    if (!content) {
      return fallback;
    }

    return JSON.parse(content) as T;
  } catch (error) {
    logger.error({ error, aiProvider }, "AI request failed");
    return fallback;
  }
};

export const translateSubtitlesToVietnamese = async (segments: SubtitleSeed[]) => {
  if (!segments.length || !openai) {
    return segments;
  }

  try {
    const translated: SubtitleSeed[] = [];

    for (const batch of chunk(segments, 20)) {
      const fallback = {
        translations: batch.map((item, index) => ({
          index,
          translatedText: item.originalText
        }))
      };
      const batchTranslated: SubtitleSeed[] = [];

      const response = await createJsonCompletion<{
        translations?: Array<{ index: number; translatedText: string }>;
      }>({
        systemPrompt:
          "Translate English subtitles to natural Vietnamese. Keep terminology accurate and concise. Return valid JSON with a translations array.",
        userPrompt: JSON.stringify(
          batch.map((item, index) => ({
            index,
            text: item.originalText
          }))
        ),
        fallback
      });

      const translations = Array.isArray(response.translations)
        ? response.translations
        : fallback.translations;

      translations.forEach((item) => {
        const source = batch[item.index];
        if (!source) {
          return;
        }

        batchTranslated.push({
          ...source,
          translatedText: item.translatedText || source.originalText
        });
      });

      if (batchTranslated.length < batch.length) {
        batch.forEach((source) => {
          if (batchTranslated.some((item) => item.startTime === source.startTime)) {
            return;
          }

          batchTranslated.push(source);
        });
      }

      translated.push(...batchTranslated);
    }

    return translated.length ? translated : segments;
  } catch (error) {
    logger.error({ error }, "Subtitle translation failed, using original transcript");
    return segments;
  }
};

export const generateSummary = async (
  title: string,
  segments: Array<{ startTime: number; originalText: string }>
) => {
  const transcript = buildTranscriptText(segments);
  const fallback = {
    summary: `${title} covers the main concepts from the imported lesson and is ready for review inside SmartLearn.`,
    keyPoints: [
      "The lesson has been imported successfully.",
      "Use the subtitle and notes panel to capture key moments.",
      "Generate flashcards and quizzes after transcript sync completes."
    ],
    takeaways: [
      "Summaries become better when subtitles are available.",
      "You can pair notes with exact timestamps for later review."
    ]
  } satisfies SummaryPayload;

  return createJsonCompletion<SummaryPayload>({
    systemPrompt:
      "You are an expert learning coach. Summarize educational videos into concise study notes. Return JSON with summary, keyPoints, and takeaways.",
    userPrompt: JSON.stringify({
      title,
      transcript
    }),
    fallback
  });
};

export const generateFlashcards = async (
  title: string,
  count: number,
  segments: Array<{ startTime: number; originalText: string }>
) => {
  const transcript = buildTranscriptText(segments);
  const fallback = Array.from({ length: count }).map((_, index) => ({
    question: `What is one important idea from ${title}? (${index + 1})`,
    answer: "Review the summary and subtitles to turn this into a more specific insight."
  })) satisfies FlashcardPayload[];

  const response = await createJsonCompletion<{ flashcards: FlashcardPayload[] }>({
    systemPrompt:
      "Create practical study flashcards from educational video transcripts. Return JSON with a flashcards array of question and answer pairs.",
    userPrompt: JSON.stringify({
      title,
      count,
      transcript
    }),
    fallback: {
      flashcards: fallback
    }
  });

  return response.flashcards.slice(0, count);
};

export const generateQuiz = async (
  title: string,
  count: number,
  segments: Array<{ startTime: number; originalText: string }>
) => {
  const transcript = buildTranscriptText(segments);
  const fallback = Array.from({ length: count }).map((_, index) => ({
    question: `Which statement best matches lesson idea ${index + 1} from ${title}?`,
    options: ["Core concept", "Random guess", "Unrelated detail", "Opposite meaning"],
    correctAnswer: "Core concept",
    explanation: "Replace this placeholder after generating with OpenAI once the transcript is available."
  })) satisfies QuizPayload[];

  const response = await createJsonCompletion<{ quiz: QuizPayload[] }>({
    systemPrompt:
      "Create multiple-choice quiz questions from educational transcripts. Return JSON with a quiz array. Each item must contain question, options, correctAnswer, and explanation.",
    userPrompt: JSON.stringify({
      title,
      count,
      transcript
    }),
    fallback: {
      quiz: fallback
    }
  });

  return response.quiz.slice(0, count).map((item) => ({
    ...item,
    options: item.options.length >= 4 ? item.options : fallback[0].options
  }));
};

export const getReviewScheduleUpdate = (currentInterval: number, rating: number) => {
  const currentIndex = Math.max(REVIEW_INTERVALS.indexOf(currentInterval), 0);

  const nextIndex =
    rating === 1
      ? 0
      : rating === 2
        ? currentIndex
        : rating === 3
          ? Math.min(currentIndex + 1, REVIEW_INTERVALS.length - 1)
          : Math.min(currentIndex + 2, REVIEW_INTERVALS.length - 1);

  const intervalDays = REVIEW_INTERVALS[nextIndex];
  const easeFactorDelta = rating === 1 ? -0.2 : rating === 2 ? -0.05 : rating === 3 ? 0.1 : 0.2;

  return {
    intervalDays,
    easeFactorDelta,
    nextReviewDate: new Date(Date.now() + intervalDays * 24 * 60 * 60 * 1000)
  };
};

export const getHealthSnapshot = async () => {
  const services = {
    database: "unknown",
    redis: "unknown",
    ai: openai ? `${aiProvider}:configured` : "missing",
    youtube: env.YOUTUBE_API_KEY ? "configured" : "missing"
  };

  try {
    await prisma.$queryRaw`SELECT 1`;
    services.database = "ok";
  } catch (error) {
    logger.error({ error }, "Database health check failed");
    services.database = "error";
  }

  try {
    await ensureRedisConnection();
    const ping = await redis.ping();
    services.redis = ping === "PONG" ? "ok" : "error";
  } catch (error) {
    logger.error({ error }, "Redis health check failed");
    services.redis = "error";
  }

  return services;
};

export const formatSeconds = (value: number) => {
  const minutes = Math.floor(value / 60);
  const seconds = Math.floor(value % 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
};
