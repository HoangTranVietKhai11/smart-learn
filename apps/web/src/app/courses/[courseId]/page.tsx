"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowRight, Clock3, ListVideo } from "lucide-react";

import { apiClient, formatHours, getErrorMessage, type Course } from "@/lib/api";
import { useSessionHydrated, useSessionStore } from "@/store/session";

export default function CourseDetailPage() {
  const params = useParams<{ courseId: string }>();
  const hydrated = useSessionHydrated();
  const token = useSessionStore((state) => state.token);

  const [course, setCourse] = useState<Course | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loadCourse = async () => {
      if (!token) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);

      try {
        const data = await apiClient.getCourse(token, params.courseId);
        setCourse(data);
      } catch (requestError) {
        setError(getErrorMessage(requestError));
      } finally {
        setLoading(false);
      }
    };

    if (hydrated) {
      void loadCourse();
    }
  }, [hydrated, params, token]);

  if (!hydrated || loading) {
    return <div className="panel p-8 text-sm text-slate-300">Loading course detail...</div>;
  }

  if (!token) {
    return (
      <div className="panel p-10 text-center">
        <h1 className="page-title">Please login first</h1>
        <p className="mt-3 text-sm text-slate-300">Course detail is available once your session is active.</p>
        <Link href="/" className="button-primary mt-6">
          Back to Home
        </Link>
      </div>
    );
  }

  if (error || !course) {
    return <div className="panel p-8 text-sm text-rose-200">{error ?? "Course not found."}</div>;
  }

  return (
    <div className="space-y-8">
      <section
        className="panel overflow-hidden"
        style={{
          backgroundImage: course.thumbnail
            ? `linear-gradient(135deg, rgba(6,11,24,0.9), rgba(6,11,24,0.7)), url(${course.thumbnail})`
            : "linear-gradient(135deg, rgba(10,185,129,0.25), rgba(56,189,248,0.15))",
          backgroundSize: "cover",
          backgroundPosition: "center"
        }}
      >
        <div className="p-5 sm:p-8 lg:p-10">
          <div className="flex flex-wrap items-center gap-3">
            <span className="pill">
              <ListVideo className="h-4 w-4" />
              {course.videoCount} lessons
            </span>
            <span className="pill">
              <Clock3 className="h-4 w-4" />
              {formatHours(course.watchedSeconds)} watched
            </span>
          </div>

          <h1 className="page-title mt-6">{course.title}</h1>
          <p className="page-subtitle mt-4">
            Move through the playlist in order, or jump back into the next unfinished lesson.
          </p>

          <div className="mt-8 h-3 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-sky-400"
              style={{ width: `${course.progressPercentage}%` }}
            />
          </div>

          <div className="mt-3 flex flex-col gap-2 text-sm text-slate-300 sm:flex-row sm:items-center sm:justify-between">
            <span>{course.completedVideos} videos completed</span>
            <span>{course.progressPercentage}% overall progress</span>
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-2xl font-semibold">Video lessons</h2>
          <p className="mt-1 text-sm text-slate-400">
            Each lesson links to the full study workspace with subtitles, notes, AI tools, and review hooks.
          </p>
        </div>

        <div className="grid gap-4">
          {course.videos.map((video) => {
            const percent = Math.round((video.watchedSeconds / Math.max(video.duration, 1)) * 100);

            return (
              <article key={video.id} className="panel p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="pill">Lesson {video.orderIndex}</span>
                      <span className="pill">{Math.round(video.duration / 60)} min</span>
                    </div>
                    <div>
                      <h3 className="break-words text-xl font-semibold">{video.title}</h3>
                      <p className="mt-2 text-sm text-slate-400">
                        {video.isCompleted ? "Completed" : `${percent}% watched so far`}
                      </p>
                    </div>
                  </div>

                  <div className="w-full max-w-xl space-y-4">
                    <div className="h-2 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-cyan-400"
                        style={{ width: `${video.isCompleted ? 100 : percent}%` }}
                      />
                    </div>
                    <div className="flex justify-stretch sm:justify-end">
                      <Link
                        href={`/courses/${course.id}/videos/${video.id}`}
                        className="button-primary w-full sm:w-auto"
                      >
                        Open Workspace
                        <ArrowRight className="ml-2 h-4 w-4" />
                      </Link>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
