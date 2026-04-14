import axios from "axios";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

const client = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json"
  }
});

const authConfig = (token: string) => ({
  headers: {
    Authorization: `Bearer ${token}`
  }
});

const unwrap = async <T>(promise: Promise<{ data: { data: T } }>) => {
  const response = await promise;
  return response.data.data;
};

export type SessionUser = {
  id: string;
  email: string;
  createdAt: string;
};

export type AuthPayload = {
  token: string;
  user: SessionUser;
};

export type CourseVideo = {
  id: string;
  title: string;
  duration: number;
  orderIndex: number;
  watchedSeconds: number;
  isCompleted: boolean;
};

export type Course = {
  id: string;
  title: string;
  youtubeUrl: string;
  thumbnail: string | null;
  createdAt: string;
  videoCount: number;
  completedVideos: number;
  watchedSeconds: number;
  progressPercentage: number;
  videos: CourseVideo[];
};

export type DashboardOverview = {
  stats: {
    courseCount: number;
    completedVideos: number;
    watchedHours: number;
    dueReviews: number;
  };
  recentCourses: Course[];
};

export type VideoWorkspace = {
  id: string;
  title: string;
  duration: number;
  youtubeVideoId: string;
  orderIndex: number;
  course: {
    id: string;
    title: string;
    thumbnail: string | null;
  };
  progress: {
    watchedSeconds: number;
    isCompleted: boolean;
  };
  lessonMap: Array<{
    id: string;
    title: string;
    orderIndex: number;
    duration: number;
  }>;
};

export type Subtitle = {
  id: string;
  videoId: string;
  startTime: number;
  endTime: number;
  originalText: string;
  translatedText: string | null;
};

export type Note = {
  id: string;
  videoId: string;
  userId: string;
  timestamp: number;
  content: string;
  createdAt: string;
};

export type Summary = {
  summary: string;
  keyPoints: string[];
  takeaways: string[];
};

export type Flashcard = {
  id: string;
  userId: string;
  videoId: string | null;
  question: string;
  answer: string;
  source: "AI" | "MANUAL";
  createdAt: string;
  schedule?: {
    id: string;
    nextReviewDate: string;
    intervalDays: number;
    easeFactor: number;
  } | null;
};

export type Quiz = {
  id: string;
  videoId: string;
  question: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
};

export type ReviewItem = {
  id: string;
  nextReviewDate: string;
  intervalDays: number;
  easeFactor: number;
  flashcard: {
    id: string;
    question: string;
    answer: string;
    source: "AI" | "MANUAL";
    video: {
      id: string;
      title: string;
      course: {
        id: string;
        title: string;
      };
    } | null;
  };
};

export const apiClient = {
  register: (payload: { email: string; password: string }) =>
    unwrap<AuthPayload>(client.post("/auth/register", payload)),
  login: (payload: { email: string; password: string }) =>
    unwrap<AuthPayload>(client.post("/auth/login", payload)),
  getDashboardOverview: (token: string) =>
    unwrap<DashboardOverview>(client.get("/dashboard/overview", authConfig(token))),
  importCourse: (token: string, payload: { url: string }) =>
    unwrap<Course>(client.post("/courses/import", payload, authConfig(token))),
  getCourses: (token: string) => unwrap<Course[]>(client.get("/courses", authConfig(token))),
  getCourse: (token: string, courseId: string) =>
    unwrap<Course>(client.get(`/courses/${courseId}`, authConfig(token))),
  getVideo: (token: string, videoId: string) =>
    unwrap<VideoWorkspace>(client.get(`/videos/${videoId}`, authConfig(token))),
  getSubtitles: (token: string, videoId: string, forceRefresh = false) =>
    unwrap<Subtitle[]>(
      client.get(`/videos/${videoId}/subtitles`, {
        ...authConfig(token),
        params: forceRefresh ? { forceRefresh: "true" } : undefined
      })
    ),
  updateProgress: (
    token: string,
    payload: { videoId: string; watchedSeconds: number; isCompleted?: boolean }
  ) => unwrap(client.post("/progress", payload, authConfig(token))),
  listNotes: (token: string, videoId: string) =>
    unwrap<Note[]>(client.get(`/notes/${videoId}`, authConfig(token))),
  createNote: (
    token: string,
    payload: { videoId: string; timestamp: number; content: string }
  ) => unwrap<Note>(client.post("/notes", payload, authConfig(token))),
  updateNote: (token: string, noteId: string, content: string) =>
    unwrap<Note>(client.patch(`/notes/${noteId}`, { content }, authConfig(token))),
  deleteNote: (token: string, noteId: string) =>
    unwrap<{ deleted: boolean }>(client.delete(`/notes/${noteId}`, authConfig(token))),
  getSummary: (token: string, videoId: string) =>
    unwrap<Summary>(client.post("/ai/summary", { videoId }, authConfig(token))),
  getFlashcards: (token: string, videoId: string, count = 8) =>
    unwrap<Flashcard[]>(client.post("/ai/flashcards", { videoId, count }, authConfig(token))),
  getQuiz: (token: string, videoId: string, count = 5) =>
    unwrap<Quiz[]>(client.post("/ai/quiz", { videoId, count }, authConfig(token))),
  getDueReviews: (token: string) =>
    unwrap<ReviewItem[]>(client.get("/review/due", authConfig(token))),
  submitReviewFeedback: (token: string, flashcardId: string, rating: number) =>
    unwrap(
      client.post(`/review/${flashcardId}/feedback`, { rating }, authConfig(token))
    )
};

export const getErrorMessage = (error: unknown) => {
  if (axios.isAxiosError(error)) {
    if (!error.response) {
      return "Network Error: Could not connect to the API. Please ensure the backend is running and check your CORS configuration.";
    }
    return (
      error.response?.data?.error?.message ??
      error.message ??
      "Something went wrong while contacting the API."
    );
  }

  return "Something went wrong.";
};

export const formatSeconds = (seconds: number) => {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
};

export const formatHours = (seconds: number) => `${(seconds / 3600).toFixed(1)}h`;

