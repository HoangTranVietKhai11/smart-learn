"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, BookOpen, Brain, Import, Layers3, LogOut, Sparkles } from "lucide-react";

import { apiClient, getErrorMessage } from "@/lib/api";
import { useSessionHydrated, useSessionStore } from "@/store/session";

export default function HomePage() {
  const router = useRouter();
  const hydrated = useSessionHydrated();
  const token = useSessionStore((state) => state.token);
  const user = useSessionStore((state) => state.user);
  const setSession = useSessionStore((state) => state.setSession);
  const logout = useSessionStore((state) => state.logout);

  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [importUrl, setImportUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const featureCards = [
    {
      title: "Bilingual subtitles",
      description: "Fetch English captions, translate them to Vietnamese, and jump to any sentence instantly.",
      icon: Layers3
    },
    {
      title: "AI study tools",
      description: "Generate summaries, flashcards, and quiz questions directly from the lesson transcript.",
      icon: Brain
    },
    {
      title: "Spaced repetition",
      description: "Review due flashcards with a fixed 1 -> 3 -> 7 -> 14 day progression.",
      icon: Sparkles
    }
  ];

  const handleAuth = async () => {
    setLoading(true);
    setError(null);

    try {
      const result =
        mode === "login"
          ? await apiClient.login({ email, password })
          : await apiClient.register({ email, password });

      setSession(result.token, result.user);
      router.push("/dashboard");
    } catch (authError) {
      setError(getErrorMessage(authError));
    } finally {
      setLoading(false);
    }
  };

  const handleQuickImport = async () => {
    if (!token || !importUrl.trim()) {
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await apiClient.importCourse(token, { url: importUrl.trim() });
      router.push("/dashboard");
    } catch (importError) {
      setError(getErrorMessage(importError));
    } finally {
      setLoading(false);
    }
  };

  if (!hydrated) {
    return <div className="panel p-8 text-sm text-slate-300">Preparing SmartLearn...</div>;
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
      <section className="panel overflow-hidden p-5 sm:p-8 lg:p-10">
        <div className="flex flex-wrap items-center gap-3">
          <span className="pill">
            <Import className="h-4 w-4" />
            AI-powered video learning
          </span>
          <span className="pill">YouTube import + notes + review</span>
        </div>

        <div className="mt-8 max-w-3xl space-y-5">
          <h1 className="page-title">
            Turn YouTube lessons into a structured learning system you actually come back to.
          </h1>
          <p className="page-subtitle">
            Import a video or playlist, read bilingual subtitles, write timestamped notes, generate
            study materials with AI, and review knowledge with spaced repetition in one workspace.
          </p>
        </div>

        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {featureCards.map((card, index) => (
            <div
              key={card.title}
              className="stat-card animate-rise"
              style={{ animationDelay: `${index * 120}ms` }}
            >
              <card.icon className="h-5 w-5 text-emerald-300" />
              <h2 className="mt-4 text-lg font-semibold">{card.title}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-300">{card.description}</p>
            </div>
          ))}
        </div>

        <div className="mt-10 grid gap-4 sm:grid-cols-3">
          <div className="stat-card">
            <p className="font-mono text-xs uppercase tracking-[0.22em] text-slate-400">Watch</p>
            <p className="mt-2 text-2xl font-semibold">Embedded player</p>
            <p className="mt-2 text-sm text-slate-400">Subtitles stay synced with your learning notes.</p>
          </div>
          <div className="stat-card">
            <p className="font-mono text-xs uppercase tracking-[0.22em] text-slate-400">Capture</p>
            <p className="mt-2 text-2xl font-semibold">Timestamped notes</p>
            <p className="mt-2 text-sm text-slate-400">Click any note later and jump back into the lesson.</p>
          </div>
          <div className="stat-card">
            <p className="font-mono text-xs uppercase tracking-[0.22em] text-slate-400">Retain</p>
            <p className="mt-2 text-2xl font-semibold">Review queues</p>
            <p className="mt-2 text-sm text-slate-400">Flashcards turn into a daily memory workout.</p>
          </div>
        </div>
      </section>

      <section className="panel p-5 sm:p-8">
        {token && user ? (
          <div className="space-y-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="font-mono text-xs uppercase tracking-[0.22em] text-emerald-300">Signed in</p>
                <h2 className="mt-2 break-words text-2xl font-semibold">{user.email}</h2>
                <p className="mt-2 text-sm text-slate-400">
                  Import a lesson now or jump straight into your dashboard.
                </p>
              </div>

              <button type="button" onClick={logout} className="pill w-full justify-center sm:w-auto">
                <LogOut className="h-4 w-4" />
                Logout
              </button>
            </div>

            <label className="space-y-3">
              <span className="text-sm font-medium text-slate-200">Quick import</span>
              <input
                className="input"
                placeholder="Paste a YouTube video or playlist URL"
                value={importUrl}
                onChange={(event) => setImportUrl(event.target.value)}
              />
            </label>

            <div className="grid gap-3 sm:flex sm:flex-wrap">
              <button
                type="button"
                onClick={handleQuickImport}
                disabled={loading}
                className="button-primary w-full sm:w-auto"
              >
                {loading ? "Importing..." : "Import Into Dashboard"}
              </button>
              <Link href="/dashboard" className="button-secondary w-full sm:w-auto">
                Open Dashboard
                <ArrowRight className="ml-2 h-4 w-4" />
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.22em] text-emerald-300">
                Start learning
              </p>
              <h2 className="mt-2 text-2xl font-semibold">Create your workspace</h2>
              <p className="mt-2 text-sm text-slate-400">
                Register or sign in to import courses, sync subtitles, and generate review materials.
              </p>
            </div>

            <div className="flex rounded-2xl border border-white/10 bg-white/5 p-1">
              {(["login", "register"] as const).map((entry) => (
                <button
                  key={entry}
                  type="button"
                  onClick={() => setMode(entry)}
                  className={`flex-1 rounded-2xl px-4 py-2 text-sm font-medium transition ${
                    mode === entry ? "bg-emerald-400 text-slate-950" : "text-slate-300"
                  }`}
                >
                  {entry === "login" ? "Login" : "Register"}
                </button>
              ))}
            </div>

            <label className="space-y-2">
              <span className="text-sm font-medium text-slate-200">Email</span>
              <input
                className="input"
                type="email"
                placeholder="learner@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>

            <label className="space-y-2">
              <span className="text-sm font-medium text-slate-200">Password</span>
              <input
                className="input"
                type="password"
                placeholder="At least 8 characters"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>

            {error ? <p className="rounded-2xl bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</p> : null}

            <button type="button" onClick={handleAuth} disabled={loading} className="button-primary w-full">
              {loading ? "Working..." : mode === "login" ? "Login to SmartLearn" : "Create Account"}
            </button>

            <div className="rounded-3xl border border-emerald-400/20 bg-emerald-400/8 p-5 text-sm text-slate-200">
              <div className="flex items-center gap-3">
                <BookOpen className="h-5 w-5 text-emerald-300" />
                <p className="font-medium">Extension-ready workflow</p>
              </div>
              <p className="mt-3 leading-6 text-slate-300">
                Once you have a JWT, the included Chrome extension can save the current YouTube page
                directly into this app with one click.
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
