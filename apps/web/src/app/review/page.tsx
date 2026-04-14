"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import Link from "next/link";
import { ArrowRight, Brain, RotateCcw } from "lucide-react";

import { apiClient, getErrorMessage, type ReviewItem } from "@/lib/api";
import { useSessionHydrated, useSessionStore } from "@/store/session";

export default function ReviewPage() {
  const hydrated = useSessionHydrated();
  const token = useSessionStore((state) => state.token);

  const [queue, setQueue] = useState<ReviewItem[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loadQueue = async () => {
      if (!token) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);

      try {
        const items = await apiClient.getDueReviews(token);
        setQueue(items);
      } catch (requestError) {
        setError(getErrorMessage(requestError));
      } finally {
        setLoading(false);
      }
    };

    if (hydrated) {
      void loadQueue();
    }
  }, [hydrated, token]);

  const currentCard = queue[0];

  const handleFeedback = async (rating: number) => {
    if (!token || !currentCard) {
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      await apiClient.submitReviewFeedback(token, currentCard.flashcard.id, rating);
      setQueue((current) => current.slice(1));
      setRevealed(false);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setSubmitting(false);
    }
  };

  if (!hydrated || loading) {
    return <div className="panel p-8 text-sm text-slate-300">Loading review queue...</div>;
  }

  if (!token) {
    return (
      <div className="panel p-10 text-center">
        <h1 className="page-title">Login to review</h1>
        <p className="mt-3 text-sm text-slate-300">
          Flashcard schedules are personal, so the review queue appears after authentication.
        </p>
        <Link href="/" className="button-primary mt-6">
          Back to Home
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <section className="panel p-5 sm:p-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <span className="pill">
              <Brain className="h-4 w-4" />
              Spaced repetition review
            </span>
            <h1 className="page-title mt-5">Reinforce what you learned before it fades.</h1>
            <p className="page-subtitle mt-4">
              Each response updates the next review date using the fixed 1 -&gt; 3 -&gt; 7 -&gt; 14 day ladder.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="stat-card">
              <p className="text-sm text-slate-400">Cards remaining</p>
              <p className="mt-2 text-4xl font-semibold">{queue.length}</p>
            </div>
            <div className="stat-card">
              <p className="text-sm text-slate-400">Current step</p>
              <p className="mt-2 text-4xl font-semibold">{currentCard?.intervalDays ?? 0}d</p>
            </div>
          </div>
        </div>
      </section>

      {error ? <div className="rounded-2xl bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</div> : null}

      {currentCard ? (
        <div className="grid gap-6 xl:grid-cols-[1fr_0.36fr]">
          <section className="panel p-5 sm:p-6 lg:p-8">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="font-mono text-xs uppercase tracking-[0.22em] text-emerald-300">
                  Due now
                </p>
                <h2 className="mt-2 text-2xl font-semibold">
                  {currentCard.flashcard.video?.title ?? "General review card"}
                </h2>
                <p className="mt-2 text-sm text-slate-400">
                  {currentCard.flashcard.video?.course.title ?? "SmartLearn"} - interval {currentCard.intervalDays} days
                </p>
              </div>

              <button
                type="button"
                onClick={() => setRevealed((value) => !value)}
                className="button-secondary w-full sm:w-auto"
              >
                <RotateCcw className="mr-2 h-4 w-4" />
                {revealed ? "Show Front" : "Reveal Answer"}
              </button>
            </div>

            <div className="mt-8 flip-card">
              <div className={clsx("flip-card-inner relative min-h-[300px] sm:min-h-[360px]", revealed && "is-flipped")}>
                <div className="flip-card-face absolute inset-0 rounded-[28px] border border-white/10 bg-gradient-to-br from-emerald-400/12 to-sky-400/10 p-5 sm:p-8">
                  <p className="font-mono text-xs uppercase tracking-[0.24em] text-emerald-300">Front</p>
                  <div className="mt-8 flex h-full items-center justify-center">
                    <p className="max-w-2xl text-center text-xl font-semibold leading-[1.5] sm:text-2xl sm:leading-[1.4]">
                      {currentCard.flashcard.question}
                    </p>
                  </div>
                </div>

                <div className="flip-card-face flip-card-back absolute inset-0 rounded-[28px] border border-white/10 bg-gradient-to-br from-sky-400/12 to-fuchsia-400/10 p-5 sm:p-8">
                  <p className="font-mono text-xs uppercase tracking-[0.24em] text-sky-300">Back</p>
                  <div className="mt-8 flex h-full items-center justify-center">
                    <p className="max-w-2xl text-center text-base leading-7 text-slate-200 sm:text-xl sm:leading-[1.8]">
                      {currentCard.flashcard.answer}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-8 grid gap-3 sm:grid-cols-4">
              {[
                { rating: 1, label: "Again", style: "bg-rose-500/20 text-rose-200" },
                { rating: 2, label: "Hard", style: "bg-amber-500/20 text-amber-200" },
                { rating: 3, label: "Good", style: "bg-sky-500/20 text-sky-200" },
                { rating: 4, label: "Easy", style: "bg-emerald-500/20 text-emerald-200" }
              ].map((entry) => (
                <button
                  key={entry.rating}
                  type="button"
                  disabled={submitting}
                  onClick={() => handleFeedback(entry.rating)}
                  className={`rounded-2xl border border-white/10 px-4 py-4 text-sm font-semibold transition hover:-translate-y-0.5 ${entry.style}`}
                >
                  {submitting ? "Saving..." : entry.label}
                </button>
              ))}
            </div>
          </section>

          <aside className="space-y-4">
            <div className="stat-card">
              <p className="text-sm text-slate-400">Ease factor</p>
              <p className="mt-2 text-4xl font-semibold">{currentCard.easeFactor.toFixed(2)}</p>
            </div>
            <div className="stat-card">
              <p className="text-sm text-slate-400">Next review basis</p>
              <p className="mt-2 text-xl font-semibold">{"1 -> 3 -> 7 -> 14 days"}</p>
              <p className="mt-3 text-sm leading-6 text-slate-300">
                Hard keeps the current step, good moves forward one step, and easy jumps two steps.
              </p>
            </div>
          </aside>
        </div>
      ) : (
        <div className="panel p-10 text-center">
          <h2 className="text-3xl font-semibold">No cards are due right now.</h2>
          <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-slate-300">
            Generate flashcards from a lesson or come back after your next review interval is reached.
          </p>
          <Link href="/dashboard" className="button-primary mt-6">
            Back to Dashboard
            <ArrowRight className="ml-2 h-4 w-4" />
          </Link>
        </div>
      )}
    </div>
  );
}
