"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  Brain,
  Clock3,
  Layers3,
  Plus,
  Search,
  SlidersHorizontal
} from "lucide-react";

import { apiClient, formatHours, getErrorMessage, type Course, type DashboardOverview } from "@/lib/api";
import { useSessionHydrated, useSessionStore } from "@/store/session";

type CourseFilter = "all" | "active" | "completed";
type CourseSort = "recent" | "progress" | "title" | "videos";

const getResumeLink = (course: Course) => {
  const target = course.videos.find((video) => !video.isCompleted) ?? course.videos[0];
  return target ? `/courses/${course.id}/videos/${target.id}` : `/courses/${course.id}`;
};

const getCourseState = (course: Course) => {
  if (course.videoCount > 0 && course.completedVideos === course.videoCount) {
    return "completed";
  }

  if (course.watchedSeconds > 0 || course.completedVideos > 0) {
    return "active";
  }

  return "new";
};

export default function DashboardPage() {
  const hydrated = useSessionHydrated();
  const token = useSessionStore((state) => state.token);

  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [importUrl, setImportUrl] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CourseFilter>("all");
  const [sortBy, setSortBy] = useState<CourseSort>("recent");
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    if (!token) {
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const [overviewData, courseData] = await Promise.all([
        apiClient.getDashboardOverview(token),
        apiClient.getCourses(token)
      ]);

      setOverview(overviewData);
      setCourses(courseData);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (hydrated && token) {
      void loadData();
    } else if (hydrated) {
      setLoading(false);
    }
  }, [hydrated, token]);

  const handleImport = async () => {
    if (!token || !importUrl.trim()) {
      return;
    }

    setImporting(true);
    setError(null);

    try {
      await apiClient.importCourse(token, { url: importUrl.trim() });
      setImportUrl("");
      await loadData();
    } catch (importError) {
      setError(getErrorMessage(importError));
    } finally {
      setImporting(false);
    }
  };

  if (!hydrated || loading) {
    return <div className="panel p-8 text-sm text-slate-300">Loading your dashboard...</div>;
  }

  if (!token) {
    return (
      <div className="panel p-10 text-center">
        <h1 className="page-title">Login to unlock your learning workspace</h1>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-slate-300">
          The dashboard needs an authenticated session so it can load your courses, progress, notes,
          and review queue.
        </p>
        <Link href="/" className="button-primary mt-6">
          Go to Home
        </Link>
      </div>
    );
  }

  const matchedCourses = courses.filter((course) => {
    const matchesQuery =
      !query.trim() ||
      course.title.toLowerCase().includes(query.toLowerCase()) ||
      course.videos.some((video) => video.title.toLowerCase().includes(query.toLowerCase()));

    if (!matchesQuery) {
      return false;
    }

    if (filter === "active") {
      return getCourseState(course) === "active";
    }

    if (filter === "completed") {
      return getCourseState(course) === "completed";
    }

    return true;
  });

  const filteredCourses = [...matchedCourses].sort((left, right) => {
    if (sortBy === "progress") {
      return right.progressPercentage - left.progressPercentage;
    }

    if (sortBy === "title") {
      return left.title.localeCompare(right.title);
    }

    if (sortBy === "videos") {
      return right.videoCount - left.videoCount;
    }

    return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
  });

  const activeCourses = courses.filter((course) => getCourseState(course) === "active").length;
  const completedCourses = courses.filter((course) => getCourseState(course) === "completed").length;

  return (
    <div className="space-y-8">
      <section className="panel overflow-hidden p-5 sm:p-8 lg:p-10">
        <div className="grid gap-8 xl:grid-cols-[1.15fr_0.85fr]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <span className="pill">Course Control Center</span>
              <span className="pill">Search, sort, and resume faster</span>
            </div>

            <h1 className="page-title mt-6">
              Keep your course library readable even when it starts getting big.
            </h1>
            <p className="page-subtitle mt-4">
              Import new material, surface the courses that need attention, and jump back into the
              next unfinished lesson without scanning oversized cards.
            </p>

            <div className="mt-8 flex flex-col gap-3 lg:flex-row">
              <input
                className="input"
                placeholder="Paste a YouTube video or playlist URL"
                value={importUrl}
                onChange={(event) => setImportUrl(event.target.value)}
              />
              <button
                type="button"
                onClick={handleImport}
                disabled={importing}
                className="button-primary shrink-0"
              >
                <Plus className="mr-2 h-4 w-4" />
                {importing ? "Importing..." : "Import Course"}
              </button>
            </div>

            {error ? (
              <p className="mt-4 rounded-2xl bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</p>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="stat-card">
              <BarChart3 className="h-5 w-5 text-emerald-300" />
              <p className="mt-4 text-sm text-slate-400">Total courses</p>
              <p className="mt-2 text-4xl font-semibold">{overview?.stats.courseCount ?? 0}</p>
            </div>
            <div className="stat-card">
              <BookOpenCheck className="h-5 w-5 text-sky-300" />
              <p className="mt-4 text-sm text-slate-400">Active courses</p>
              <p className="mt-2 text-4xl font-semibold">{activeCourses}</p>
            </div>
            <div className="stat-card">
              <Layers3 className="h-5 w-5 text-amber-300" />
              <p className="mt-4 text-sm text-slate-400">Completed courses</p>
              <p className="mt-2 text-4xl font-semibold">{completedCourses}</p>
            </div>
            <div className="stat-card">
              <Brain className="h-5 w-5 text-fuchsia-300" />
              <p className="mt-4 text-sm text-slate-400">Due reviews</p>
              <p className="mt-2 text-4xl font-semibold">{overview?.stats.dueReviews ?? 0}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-6 xl:grid-cols-[0.34fr_0.66fr]">
        <aside className="space-y-6">
          <div className="panel p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="font-mono text-xs uppercase tracking-[0.24em] text-emerald-300">
                  Quick pulse
                </p>
                <h2 className="mt-2 text-2xl font-semibold">Recent momentum</h2>
              </div>
              <Link href="/review" className="pill w-full justify-center sm:w-auto">
                Open Review Queue
              </Link>
            </div>

            <div className="mt-5 space-y-3">
              {(overview?.recentCourses ?? []).length ? (
                (overview?.recentCourses ?? []).map((course) => (
                  <Link
                    key={course.id}
                    href={getResumeLink(course)}
                    className="block rounded-3xl border border-white/10 bg-white/5 p-4 transition hover:border-emerald-400/30 hover:bg-white/10"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="line-clamp-2 text-base font-semibold text-slate-100">{course.title}</p>
                        <p className="mt-1 text-sm text-slate-400">
                          {course.completedVideos}/{course.videoCount} videos complete
                        </p>
                      </div>
                      <span className="pill shrink-0">{course.progressPercentage}%</span>
                    </div>
                    <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400"
                        style={{ width: `${course.progressPercentage}%` }}
                      />
                    </div>
                  </Link>
                ))
              ) : (
                <div className="rounded-3xl border border-dashed border-white/10 p-5 text-sm text-slate-400">
                  Your latest learning activity will show up here after the first import.
                </div>
              )}
            </div>
          </div>

          <div className="panel p-6">
            <div className="flex items-center gap-3">
              <Clock3 className="h-5 w-5 text-amber-300" />
              <div>
                <h2 className="text-xl font-semibold">Watch time</h2>
                <p className="text-sm text-slate-400">A lighter overview of your study volume.</p>
              </div>
            </div>

            <div className="mt-6 rounded-[28px] border border-white/10 bg-gradient-to-br from-emerald-400/10 to-sky-400/10 p-5">
              <p className="text-sm text-slate-400">Tracked watch time</p>
              <p className="mt-2 text-4xl font-semibold">{overview?.stats.watchedHours ?? 0}h</p>
              <p className="mt-3 text-sm leading-6 text-slate-300">
                Use the filters on the right to find the courses that deserve your next session.
              </p>
            </div>
          </div>
        </aside>

        <section className="panel p-4 sm:p-6">
          <div className="flex flex-col gap-4 border-b border-white/10 pb-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
              <div className="min-w-0">
                <h2 className="text-2xl font-semibold">Course library</h2>
                <p className="mt-1 text-sm text-slate-400">
                  Designed for scanning, sorting, and getting back to the right lesson quickly.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="pill">{filteredCourses.length} shown</span>
                <span className="pill">{courses.length} total</span>
              </div>
            </div>

            <div className="grid gap-3 lg:grid-cols-[1fr_auto_auto]">
              <label className="relative block">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  className="input pl-11"
                  placeholder="Search course titles or lesson names"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>

              <div className="relative">
                <SlidersHorizontal className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <select
                  value={filter}
                  onChange={(event) => setFilter(event.target.value as CourseFilter)}
                  className="input w-full min-w-0 appearance-none pl-11 lg:min-w-[170px]"
                >
                  <option value="all">All courses</option>
                  <option value="active">In progress</option>
                  <option value="completed">Completed</option>
                </select>
              </div>

              <select
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value as CourseSort)}
                className="input w-full min-w-0 appearance-none lg:min-w-[170px]"
              >
                <option value="recent">Sort: newest</option>
                <option value="progress">Sort: progress</option>
                <option value="title">Sort: title</option>
                <option value="videos">Sort: video count</option>
              </select>
            </div>
          </div>

          <div className="mt-5 space-y-4">
            {filteredCourses.length ? (
              filteredCourses.map((course) => {
                const nextVideo = course.videos.find((video) => !video.isCompleted) ?? course.videos[0];
                const state = getCourseState(course);

                return (
                  <article
                    key={course.id}
                    className="overflow-hidden rounded-[30px] border border-white/10 bg-white/5 transition hover:border-emerald-400/25 hover:bg-white/[0.07]"
                  >
                    <div className="grid gap-0 lg:grid-cols-[220px_1fr]">
                      <div
                        className="min-h-[160px] bg-cover bg-center sm:min-h-[180px]"
                        style={{
                          backgroundImage: course.thumbnail
                            ? `linear-gradient(180deg, rgba(2,6,23,0.22), rgba(2,6,23,0.82)), url(${course.thumbnail})`
                            : "linear-gradient(135deg, rgba(10,185,129,0.25), rgba(56,189,248,0.15))"
                        }}
                      />

                      <div className="p-4 sm:p-6">
                        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                          <div className="min-w-0 max-w-3xl">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="pill">
                                {state === "completed"
                                  ? "Completed"
                                  : state === "active"
                                    ? "In progress"
                                    : "Not started"}
                              </span>
                              <span className="pill">{course.videoCount} lessons</span>
                              <span className="pill">{formatHours(course.watchedSeconds)}</span>
                            </div>

                            <h3 className="mt-4 line-clamp-2 text-xl font-semibold leading-snug text-white sm:text-2xl">
                              {course.title}
                            </h3>
                            <p className="mt-3 text-sm leading-6 text-slate-300">
                              {course.completedVideos} of {course.videoCount} videos completed. Next up:{" "}
                              <span className="line-clamp-2 font-medium text-slate-100">
                                {nextVideo?.title ?? "Ready to start"}
                              </span>
                            </p>
                          </div>

                          <div className="w-full rounded-3xl border border-white/10 bg-slate-950/35 px-5 py-4 text-left sm:w-auto sm:shrink-0 sm:text-right">
                            <p className="text-sm text-slate-400">Progress</p>
                            <p className="mt-1 text-3xl font-semibold">{course.progressPercentage}%</p>
                          </div>
                        </div>

                        <div className="mt-5 h-2.5 overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-cyan-400 to-sky-400"
                            style={{ width: `${course.progressPercentage}%` }}
                          />
                        </div>

                        <div className="mt-5 grid gap-3 xl:grid-cols-[1fr_auto] xl:items-end">
                          <div className="grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">
                            {(course.videos.slice(0, 3) || []).map((video) => {
                              const videoProgress = Math.round(
                                (video.watchedSeconds / Math.max(video.duration, 1)) * 100
                              );

                              return (
                                <div
                                  key={video.id}
                                  className="rounded-2xl border border-white/10 bg-slate-950/35 px-3 py-3 text-sm"
                                >
                                  <p className="line-clamp-2 font-medium leading-5 text-slate-100">
                                    {video.title}
                                  </p>
                                  <p className="mt-1 text-xs text-slate-400">
                                    {video.isCompleted ? "Done" : `${videoProgress}% watched`}
                                  </p>
                                </div>
                              );
                            })}
                          </div>

                          <div className="grid gap-3 sm:flex sm:flex-wrap xl:justify-end">
                            <Link
                              href={`/courses/${course.id}`}
                              className="button-secondary w-full sm:w-auto"
                            >
                              <span className="sm:hidden">Detail</span>
                              <span className="hidden sm:inline">Course Detail</span>
                            </Link>
                            <Link
                              href={getResumeLink(course)}
                              className="button-primary w-full sm:w-auto"
                            >
                              <span className="sm:hidden">Resume</span>
                              <span className="hidden sm:inline">Resume Learning</span>
                              <ArrowRight className="ml-2 h-4 w-4" />
                            </Link>
                          </div>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })
            ) : (
              <div className="rounded-[30px] border border-dashed border-white/10 p-10 text-center text-slate-300">
                No courses match your current search or filter. Try a different keyword, or import a new
                YouTube lesson.
              </div>
            )}
          </div>
        </section>
      </section>
    </div>
  );
}
