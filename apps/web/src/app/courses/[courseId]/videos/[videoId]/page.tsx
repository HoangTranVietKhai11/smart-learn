"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import Link from "next/link";
import { useParams } from "next/navigation";
import YouTube from "react-youtube";
import {
  Brain,
  CheckCircle2,
  FileText,
  Layers3,
  Pencil,
  RefreshCcw,
  Sparkles,
  Trash2
} from "lucide-react";

import {
  apiClient,
  formatSeconds,
  getErrorMessage,
  type Flashcard,
  type Note,
  type Quiz,
  type Subtitle,
  type Summary,
  type VideoWorkspace
} from "@/lib/api";
import { useSessionHydrated, useSessionStore } from "@/store/session";

type AiTab = "summary" | "flashcards" | "quiz";

export default function VideoWorkspacePage() {
  const params = useParams<{ courseId: string; videoId: string }>();
  const hydrated = useSessionHydrated();
  const token = useSessionStore((state) => state.token);

  const [video, setVideo] = useState<VideoWorkspace | null>(null);
  const [subtitles, setSubtitles] = useState<Subtitle[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [quiz, setQuiz] = useState<Quiz[]>([]);
  const [activeTab, setActiveTab] = useState<AiTab>("summary");
  const [currentTime, setCurrentTime] = useState(0);
  const [noteInput, setNoteInput] = useState("");
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState("");
  const [quizAnswers, setQuizAnswers] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [subtitleLoading, setSubtitleLoading] = useState(false);
  const [tabLoading, setTabLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subtitleNotice, setSubtitleNotice] = useState<string | null>(null);
  const [overlayEnabled, setOverlayEnabled] = useState(true);

  const playerRef = useRef<any>(null);
  const lastProgressSentRef = useRef(0);

  const loadSubtitles = async (forceRefresh = false) => {
    if (!token) {
      return;
    }

    setSubtitleLoading(true);
    setSubtitleNotice(null);

    try {
      const subtitleData = await apiClient.getSubtitles(token, params.videoId, forceRefresh);
      setSubtitles(subtitleData);

      if (!subtitleData.length) {
        setSubtitleNotice(
          "This lesson still has no subtitle lines after auto-transcription. You can keep watching and using notes or AI."
        );
      }
    } catch {
      setSubtitles([]);
      setSubtitleNotice(
        "Subtitles are unavailable for this lesson right now. The rest of the workspace is still ready."
      );
    } finally {
      setSubtitleLoading(false);
    }
  };

  const loadWorkspace = async (forceSubtitleRefresh = false) => {
    if (!token) {
      return;
    }

    setLoading(true);
    setError(null);
    setSubtitles([]);
    setSubtitleNotice(null);

    try {
      const [videoResult, noteResult] = await Promise.allSettled([
        apiClient.getVideo(token, params.videoId),
        apiClient.listNotes(token, params.videoId)
      ]);

      if (videoResult.status === "rejected") {
        throw videoResult.reason;
      }

      const videoData = videoResult.value;

      setVideo(videoData);
      setCurrentTime(videoData.progress.watchedSeconds ?? 0);

      if (noteResult.status === "fulfilled") {
        setNotes(noteResult.value);
      } else {
        setNotes([]);
        setError(getErrorMessage(noteResult.reason));
      }
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
    }

    void loadSubtitles(forceSubtitleRefresh);
  };

  useEffect(() => {
    if (hydrated && token) {
      void loadWorkspace();
    } else if (hydrated) {
      setLoading(false);
    }
  }, [hydrated, params.videoId, token]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      const playerTime = playerRef.current?.getCurrentTime?.() ?? 0;
      setCurrentTime(playerTime);
    }, 1000);

    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!token || !video) {
      return;
    }

    const interval = window.setInterval(async () => {
      const watchedSeconds = playerRef.current?.getCurrentTime?.() ?? currentTime;

      if (Math.abs(watchedSeconds - lastProgressSentRef.current) < 10) {
        return;
      }

      lastProgressSentRef.current = watchedSeconds;

      try {
        await apiClient.updateProgress(token, {
          videoId: video.id,
          watchedSeconds,
          isCompleted: watchedSeconds >= video.duration * 0.9
        });
      } catch {
        // Ignore background progress sync failures in the UI.
      }
    }, 15_000);

    return () => window.clearInterval(interval);
  }, [token, video]);

  const currentSubtitle = subtitles.find(
    (item) => currentTime >= item.startTime && currentTime <= item.endTime
  );
  const overlayAvailable = Boolean(currentSubtitle);
  const showOverlay = overlayEnabled && overlayAvailable;

  const handleJump = (seconds: number) => {
    playerRef.current?.seekTo?.(seconds, true);
    setCurrentTime(seconds);
  };

  const handleCreateNote = async () => {
    if (!token || !video || !noteInput.trim()) {
      return;
    }

    try {
      await apiClient.createNote(token, {
        videoId: video.id,
        timestamp: currentTime,
        content: noteInput.trim()
      });

      setNoteInput("");
      const noteData = await apiClient.listNotes(token, video.id);
      setNotes(noteData);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    }
  };

  const handleUpdateNote = async (noteId: string) => {
    if (!token || !editingContent.trim()) {
      return;
    }

    try {
      await apiClient.updateNote(token, noteId, editingContent.trim());
      const noteData = await apiClient.listNotes(token, params.videoId);
      setNotes(noteData);
      setEditingNoteId(null);
      setEditingContent("");
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!token) {
      return;
    }

    try {
      await apiClient.deleteNote(token, noteId);
      setNotes((current) => current.filter((item) => item.id !== noteId));
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    }
  };

  const loadSummary = async () => {
    if (!token || !video) {
      return;
    }

    setTabLoading(true);
    try {
      const data = await apiClient.getSummary(token, video.id);
      setSummary(data);
      setActiveTab("summary");
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setTabLoading(false);
    }
  };

  const loadFlashcards = async () => {
    if (!token || !video) {
      return;
    }

    setTabLoading(true);
    try {
      const data = await apiClient.getFlashcards(token, video.id, 8);
      setFlashcards(data);
      setActiveTab("flashcards");
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setTabLoading(false);
    }
  };

  const loadQuiz = async () => {
    if (!token || !video) {
      return;
    }

    setTabLoading(true);
    try {
      const data = await apiClient.getQuiz(token, video.id, 5);
      setQuiz(data);
      setActiveTab("quiz");
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setTabLoading(false);
    }
  };

  if (!hydrated || loading) {
    return <div className="panel p-8 text-sm text-slate-300">Loading study workspace...</div>;
  }

  if (!token) {
    return (
      <div className="panel p-10 text-center">
        <h1 className="page-title">Login required</h1>
        <p className="mt-3 text-sm text-slate-300">The video workspace loads subtitles and notes for your account.</p>
        <Link href="/" className="button-primary mt-6">
          Back to Home
        </Link>
      </div>
    );
  }

  if (error && !video) {
    return <div className="panel p-8 text-sm text-rose-200">{error}</div>;
  }

  if (!video) {
    return <div className="panel p-8 text-sm text-slate-300">Video not found.</div>;
  }

  const previousLesson = video.lessonMap.find((item) => item.orderIndex === video.orderIndex - 1);
  const nextLesson = video.lessonMap.find((item) => item.orderIndex === video.orderIndex + 1);

  return (
    <div className="space-y-6">
      <section className="panel p-5 sm:p-6 lg:p-8">
        <div className="flex flex-col gap-6 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0 space-y-3">
            <span className="pill">Course workspace</span>
            <h1 className="page-title">{video.title}</h1>
            <p className="page-subtitle">
              Track playback, click bilingual subtitles, write notes at exact timestamps, and generate
              AI study assets without leaving the lesson.
            </p>
          </div>

          <div className="grid w-full gap-3 sm:flex sm:w-auto sm:flex-wrap">
            {previousLesson ? (
              <Link
                href={`/courses/${params.courseId}/videos/${previousLesson.id}`}
                className="button-secondary w-full sm:w-auto"
              >
                Previous Lesson
              </Link>
            ) : null}
            {nextLesson ? (
              <Link
                href={`/courses/${params.courseId}/videos/${nextLesson.id}`}
                className="button-primary w-full sm:w-auto"
              >
                Next Lesson
              </Link>
            ) : null}
          </div>
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[1.25fr_0.75fr]">
        <div className="space-y-6">
          <section className="panel overflow-hidden p-3">
            <div className="relative overflow-hidden rounded-[22px] border border-white/10">
              <YouTube
                videoId={video.youtubeVideoId}
                opts={{
                  width: "100%",
                  height: "100%",
                  playerVars: {
                    autoplay: 0,
                    start: Math.floor(video.progress.watchedSeconds ?? 0),
                    cc_load_policy: 0,
                    iv_load_policy: 3,
                    rel: 0
                  }
                }}
                onReady={(event) => {
                  playerRef.current = event.target;
                  if (video.progress.watchedSeconds) {
                    event.target.seekTo(video.progress.watchedSeconds, true);
                  }
                }}
                className="youtube-frame"
              />

              <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-3 pb-3 sm:px-5 sm:pb-5">
                <div
                  className={clsx(
                    "mx-auto max-w-3xl rounded-[28px] border border-white/10 bg-slate-950/40 p-3 backdrop-blur-md transition duration-300 sm:p-4",
                    showOverlay
                      ? "translate-y-0 opacity-100"
                      : "translate-y-4 opacity-0"
                  )}
                >
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <span className="inline-flex items-center rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.22em] text-emerald-200">
                      AI subtitle overlay
                    </span>
                    <span className="hidden text-[11px] font-medium text-slate-400 sm:inline">
                      Synced from SmartLearn transcript
                    </span>
                  </div>

                  {currentSubtitle ? (
                    <div className="space-y-2 text-center">
                      <p className="text-base font-semibold leading-6 text-white drop-shadow-[0_4px_24px_rgba(15,23,42,0.85)] sm:text-2xl sm:leading-9">
                        {currentSubtitle.originalText}
                      </p>
                      {currentSubtitle.translatedText &&
                      currentSubtitle.translatedText !== currentSubtitle.originalText ? (
                        <p className="text-sm leading-6 text-emerald-100/90 drop-shadow-[0_4px_24px_rgba(15,23,42,0.75)] sm:text-lg sm:leading-8">
                          {currentSubtitle.translatedText}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <div className="text-center text-xs leading-5 text-slate-300 sm:text-sm">
                      {subtitles.length
                        ? "Waiting for the next subtitle line..."
                        : "Generate subtitles to see the AI overlay on top of the video."}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-3 px-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-2">
                <span className="pill">{video.course.title}</span>
                <span className="pill">{formatSeconds(currentTime)} current time</span>
                <span className="pill">{video.progress.isCompleted ? "Completed" : "In progress"}</span>
                <button
                  type="button"
                  onClick={() => setOverlayEnabled((current) => !current)}
                  className={clsx(
                    "pill transition",
                    overlayEnabled
                      ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-100"
                      : "text-slate-300"
                  )}
                >
                  {overlayEnabled ? "AI overlay on" : "AI overlay off"}
                </button>
              </div>

              <button
                type="button"
                onClick={() => void loadSubtitles(true)}
                disabled={subtitleLoading}
                className="button-secondary w-full sm:w-auto"
              >
                <RefreshCcw className="mr-2 h-4 w-4" />
                {subtitleLoading ? "Syncing transcript..." : "Refresh subtitles"}
              </button>
            </div>
          </section>

          <section className="panel p-5 sm:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h2 className="text-2xl font-semibold">Subtitle stream</h2>
                <p className="mt-1 text-sm text-slate-400">
                  SmartLearn keeps this transcript aligned with the video and can mirror it on top of
                  the player.
                </p>
              </div>
              <span className="pill">
                {subtitleLoading ? "Syncing..." : `${subtitles.length} lines`}
              </span>
            </div>

            {subtitleNotice ? (
              <div className="mt-5 rounded-3xl border border-amber-400/20 bg-amber-400/10 px-4 py-4 text-sm leading-6 text-amber-100">
                {subtitleNotice}
              </div>
            ) : null}

            <div className="mt-6 max-h-[420px] space-y-2 overflow-y-auto pr-2 sm:max-h-[560px]">
              {subtitles.length ? (
                subtitles.map((subtitle) => (
                  <button
                    key={subtitle.id}
                    type="button"
                    onClick={() => handleJump(subtitle.startTime)}
                    className={clsx(
                      "subtitle-line block w-full text-left",
                      currentSubtitle?.id === subtitle.id && "subtitle-line-active"
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <span className="mt-1 font-mono text-xs text-slate-500">
                        {formatSeconds(subtitle.startTime)}
                      </span>
                      <div className="min-w-0 space-y-2 break-words">
                        <p>{subtitle.originalText}</p>
                        {subtitle.translatedText && subtitle.translatedText !== subtitle.originalText ? (
                          <p className="text-slate-400">{subtitle.translatedText}</p>
                        ) : null}
                      </div>
                    </div>
                  </button>
                ))
              ) : (
                <div className="rounded-3xl border border-dashed border-white/10 p-5 text-sm leading-6 text-slate-400">
                  No subtitle lines are available for this lesson yet. You can still watch the video,
                  write notes, and try the AI panel.
                </div>
              )}
            </div>
          </section>
        </div>

        <div className="space-y-6">
          <section className="panel p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <Pencil className="h-5 w-5 text-emerald-300" />
              <div>
                <h2 className="text-xl font-semibold">Notes</h2>
                <p className="text-sm text-slate-400">Capture ideas at the current timestamp.</p>
              </div>
            </div>

            <div className="mt-5 space-y-3">
              <div className="rounded-2xl border border-emerald-400/15 bg-emerald-400/5 px-4 py-3 text-sm text-slate-300">
                New note time: <span className="font-mono text-emerald-300">{formatSeconds(currentTime)}</span>
              </div>
              <textarea
                className="input min-h-[120px] resize-none"
                placeholder="Write the insight you want to remember from this exact moment..."
                value={noteInput}
                onChange={(event) => setNoteInput(event.target.value)}
              />
              <button type="button" onClick={handleCreateNote} className="button-primary w-full">
                Save Timestamped Note
              </button>
            </div>

            <div className="mt-6 space-y-3">
              {notes.length ? (
                notes.map((note) => (
                  <div key={note.id} className="rounded-3xl border border-white/10 bg-white/5 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <button type="button" onClick={() => handleJump(note.timestamp)} className="pill">
                        {formatSeconds(note.timestamp)}
                      </button>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingNoteId(note.id);
                            setEditingContent(note.content);
                          }}
                          className="pill"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => handleDeleteNote(note.id)} className="pill">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {editingNoteId === note.id ? (
                      <div className="mt-3 space-y-3">
                        <textarea
                          className="input min-h-[100px] resize-none"
                          value={editingContent}
                          onChange={(event) => setEditingContent(event.target.value)}
                        />
                        <div className="grid gap-3 sm:flex">
                          <button
                            type="button"
                            onClick={() => handleUpdateNote(note.id)}
                            className="button-primary w-full sm:w-auto"
                          >
                            Update
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingNoteId(null)}
                            className="button-secondary w-full sm:w-auto"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-3 text-sm leading-6 text-slate-300">{note.content}</p>
                    )}
                  </div>
                ))
              ) : (
                <div className="rounded-3xl border border-dashed border-white/10 p-5 text-sm text-slate-400">
                  No notes yet. Add one while the lesson is fresh.
                </div>
              )}
            </div>
          </section>

          <section className="panel p-5 sm:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h2 className="text-xl font-semibold">AI study panel</h2>
                <p className="text-sm text-slate-400">Generate reusable learning artifacts from the transcript.</p>
              </div>
              {tabLoading ? <span className="pill">Generating...</span> : null}
            </div>

            <div className="mt-5 grid grid-cols-1 gap-2 rounded-2xl border border-white/10 bg-white/5 p-1 sm:grid-cols-3">
              {[
                { id: "summary", label: "Summary", icon: FileText, action: loadSummary },
                { id: "flashcards", label: "Flashcards", icon: Layers3, action: loadFlashcards },
                { id: "quiz", label: "Quiz", icon: Brain, action: loadQuiz }
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={tab.action}
                  className={clsx(
                    "rounded-2xl px-3 py-3 text-sm font-medium transition",
                    activeTab === tab.id ? "bg-emerald-400 text-slate-950" : "text-slate-300"
                  )}
                >
                  <span className="flex items-center justify-center gap-2 sm:justify-center">
                    <tab.icon className="h-4 w-4" />
                    {tab.label}
                  </span>
                </button>
              ))}
            </div>

            {error ? <p className="mt-4 rounded-2xl bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</p> : null}

            <div className="mt-6">
              {activeTab === "summary" ? (
                summary ? (
                  <div className="space-y-5">
                    <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
                      <div className="flex items-center gap-3">
                        <Sparkles className="h-5 w-5 text-emerald-300" />
                        <h3 className="text-lg font-semibold">Summary</h3>
                      </div>
                      <p className="mt-4 text-sm leading-7 text-slate-300">{summary.summary}</p>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
                        <h4 className="font-semibold">Key points</h4>
                        <ul className="mt-4 space-y-3 text-sm text-slate-300">
                          {summary.keyPoints.map((item) => (
                            <li key={item} className="rounded-2xl border border-white/10 bg-slate-950/40 px-3 py-3">
                              {item}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
                        <h4 className="font-semibold">Takeaways</h4>
                        <ul className="mt-4 space-y-3 text-sm text-slate-300">
                          {summary.takeaways.map((item) => (
                            <li key={item} className="rounded-2xl border border-white/10 bg-slate-950/40 px-3 py-3">
                              {item}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-3xl border border-dashed border-white/10 p-5 text-sm text-slate-400">
                    Generate a summary to get a concise overview before making flashcards or quizzes.
                  </div>
                )
              ) : null}

              {activeTab === "flashcards" ? (
                flashcards.length ? (
                  <div className="space-y-3">
                    {flashcards.map((card, index) => (
                      <div key={card.id} className="rounded-3xl border border-white/10 bg-white/5 p-5">
                        <p className="font-mono text-xs uppercase tracking-[0.22em] text-emerald-300">
                          Card {index + 1}
                        </p>
                        <p className="mt-3 text-base font-semibold">{card.question}</p>
                        <p className="mt-3 text-sm leading-6 text-slate-300">{card.answer}</p>
                      </div>
                    ))}
                    <Link href="/review" className="button-primary w-full">
                      Open Review Queue
                    </Link>
                  </div>
                ) : (
                  <div className="rounded-3xl border border-dashed border-white/10 p-5 text-sm text-slate-400">
                    Generate flashcards to create review-ready prompts from this lesson.
                  </div>
                )
              ) : null}

              {activeTab === "quiz" ? (
                quiz.length ? (
                  <div className="space-y-4">
                    {quiz.map((item, index) => {
                      const answer = quizAnswers[item.id];
                      const isCorrect = answer === item.correctAnswer;

                      return (
                        <div key={item.id} className="rounded-3xl border border-white/10 bg-white/5 p-5">
                          <p className="font-mono text-xs uppercase tracking-[0.22em] text-sky-300">
                            Question {index + 1}
                          </p>
                          <p className="mt-3 text-base font-semibold">{item.question}</p>

                          <div className="mt-4 grid gap-2">
                            {item.options.map((option) => {
                              const selected = answer === option;
                              const correct = item.correctAnswer === option;

                              return (
                                <button
                                  key={option}
                                  type="button"
                                  onClick={() => setQuizAnswers((current) => ({ ...current, [item.id]: option }))}
                                  className={clsx(
                                    "rounded-2xl border px-4 py-3 text-left text-sm transition",
                                    selected && correct && "border-emerald-400/40 bg-emerald-400/10",
                                    selected && !correct && "border-rose-400/40 bg-rose-400/10",
                                    !selected && "border-white/10 bg-slate-950/30 hover:bg-white/5"
                                  )}
                                >
                                  {option}
                                </button>
                              );
                            })}
                          </div>

                          {answer ? (
                            <div className="mt-4 rounded-2xl border border-white/10 bg-slate-950/40 p-4">
                              <div className="flex items-center gap-2 text-sm">
                                <CheckCircle2 className={clsx("h-4 w-4", isCorrect ? "text-emerald-300" : "text-rose-300")} />
                                <span className={isCorrect ? "text-emerald-200" : "text-rose-200"}>
                                  Correct answer: {item.correctAnswer}
                                </span>
                              </div>
                              <p className="mt-3 text-sm leading-6 text-slate-300">{item.explanation}</p>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-3xl border border-dashed border-white/10 p-5 text-sm text-slate-400">
                    Generate a quiz to test whether the main ideas actually stuck.
                  </div>
                )
              ) : null}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
