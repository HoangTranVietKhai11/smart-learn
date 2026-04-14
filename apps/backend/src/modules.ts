import { FlashcardSource } from "@prisma/client";
import { Router, type Express } from "express";
import { z } from "zod";

import {
  ApiError,
  asyncHandler,
  authenticate,
  comparePassword,
  hashPassword,
  logger,
  signAccessToken,
  type AuthenticatedRequest,
  validate
} from "./config";
import {
  fetchPlaylistMetadata,
  fetchVideoMetadata,
  fetchYoutubeSubtitles,
  formatSeconds,
  generateFlashcards,
  generateQuiz,
  generateSummary,
  getCachedJson,
  getHealthSnapshot,
  getReviewScheduleUpdate,
  parseYoutubeUrl,
  prisma,
  cacheGetOrSet,
  setCachedJson,
  transcribeYoutubeAudio,
  translateSubtitlesToVietnamese
} from "./platform";

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128)
});

const loginSchema = registerSchema;

const importCourseSchema = z.object({
  url: z.string().url()
});

const courseParamsSchema = z.object({
  courseId: z.string().uuid()
});

const videoParamsSchema = z.object({
  id: z.string().uuid()
});

const noteCreateSchema = z.object({
  videoId: z.string().uuid(),
  timestamp: z.coerce.number().min(0),
  content: z.string().trim().min(1).max(1_500)
});

const noteUpdateSchema = z.object({
  content: z.string().trim().min(1).max(1_500)
});

const noteParamsSchema = z.object({
  id: z.string().uuid()
});

const noteVideoParamsSchema = z.object({
  videoId: z.string().uuid()
});

const aiSchema = z.object({
  videoId: z.string().uuid(),
  count: z.coerce.number().int().min(1).max(12).optional()
});

const progressSchema = z.object({
  videoId: z.string().uuid(),
  watchedSeconds: z.coerce.number().min(0),
  isCompleted: z.boolean().optional().default(false)
});

const reviewParamsSchema = z.object({
  flashcardId: z.string().uuid()
});

const reviewFeedbackSchema = z.object({
  rating: z.coerce.number().int().min(1).max(4)
});

const forceRefreshSchema = z.object({
  forceRefresh: z
    .union([z.literal("true"), z.literal("false")])
    .optional()
});

const publicUserSelect = {
  id: true,
  email: true,
  createdAt: true
} as const;

class AuthRepository {
  findByEmail(email: string) {
    return prisma.user.findUnique({
      where: { email }
    });
  }

  createUser(email: string, passwordHash: string) {
    return prisma.user.create({
      data: {
        email,
        passwordHash
      },
      select: publicUserSelect
    });
  }
}

class CourseRepository {
  findByUserAndUrl(userId: string, youtubeUrl: string) {
    return prisma.course.findUnique({
      where: {
        userId_youtubeUrl: {
          userId,
          youtubeUrl
        }
      },
      include: {
        videos: {
          orderBy: {
            orderIndex: "asc"
          }
        }
      }
    });
  }

  createImportedCourse(input: {
    userId: string;
    title: string;
    youtubeUrl: string;
    thumbnail: string | null;
    videos: Array<{
      title: string;
      youtubeVideoId: string;
      duration: number;
      orderIndex: number;
    }>;
  }) {
    return prisma.course.create({
      data: {
        title: input.title,
        youtubeUrl: input.youtubeUrl,
        thumbnail: input.thumbnail ?? undefined,
        userId: input.userId,
        videos: {
          create: input.videos
        }
      },
      include: {
        videos: {
          orderBy: {
            orderIndex: "asc"
          }
        }
      }
    });
  }

  listForUser(userId: string) {
    return prisma.course.findMany({
      where: { userId },
      include: {
        videos: {
          orderBy: {
            orderIndex: "asc"
          },
          include: {
            progress: {
              where: { userId },
              select: {
                watchedSeconds: true,
                isCompleted: true
              }
            }
          }
        }
      },
      orderBy: {
        createdAt: "desc"
      }
    });
  }

  getDetailedCourse(userId: string, courseId: string) {
    return prisma.course.findFirst({
      where: {
        id: courseId,
        userId
      },
      include: {
        videos: {
          orderBy: {
            orderIndex: "asc"
          },
          include: {
            progress: {
              where: { userId },
              select: {
                watchedSeconds: true,
                isCompleted: true
              }
            }
          }
        }
      }
    });
  }

  countForUser(userId: string) {
    return prisma.course.count({
      where: { userId }
    });
  }
}

class VideoRepository {
  getScopedVideo(userId: string, videoId: string) {
    return prisma.video.findFirst({
      where: {
        id: videoId,
        course: {
          userId
        }
      },
      include: {
        course: {
          select: {
            id: true,
            title: true,
            thumbnail: true,
            videos: {
              orderBy: {
                orderIndex: "asc"
              },
              select: {
                id: true,
                title: true,
                orderIndex: true,
                duration: true
              }
            }
          }
        },
        progress: {
          where: { userId },
          take: 1
        }
      }
    });
  }

  async requireScopedVideo(userId: string, videoId: string) {
    const video = await this.getScopedVideo(userId, videoId);
    if (!video) {
      throw new ApiError(404, "Video not found");
    }
    return video;
  }

  async upsertProgress(input: {
    userId: string;
    videoId: string;
    watchedSeconds: number;
    isCompleted: boolean;
  }) {
    const existing = await prisma.progress.findUnique({
      where: {
        userId_videoId: {
          userId: input.userId,
          videoId: input.videoId
        }
      }
    });

    if (existing) {
      return prisma.progress.update({
        where: { id: existing.id },
        data: {
          watchedSeconds: Math.max(existing.watchedSeconds, input.watchedSeconds),
          isCompleted: existing.isCompleted || input.isCompleted
        }
      });
    }

    return prisma.progress.create({
      data: input
    });
  }

  countCompleted(userId: string) {
    return prisma.progress.count({
      where: {
        userId,
        isCompleted: true
      }
    });
  }

  sumWatchedSeconds(userId: string) {
    return prisma.progress.aggregate({
      where: { userId },
      _sum: {
        watchedSeconds: true
      }
    });
  }
}

class SubtitleRepository {
  listByVideo(videoId: string) {
    return prisma.subtitle.findMany({
      where: { videoId },
      orderBy: {
        startTime: "asc"
      }
    });
  }

  async replaceForVideo(videoId: string, subtitles: Array<{
    startTime: number;
    endTime: number;
    originalText: string;
    translatedText: string;
  }>) {
    await prisma.$transaction([
      prisma.subtitle.deleteMany({
        where: { videoId }
      }),
      prisma.subtitle.createMany({
        data: subtitles.map((item) => ({
          videoId,
          startTime: item.startTime,
          endTime: item.endTime,
          originalText: item.originalText,
          translatedText: item.translatedText
        }))
      })
    ]);

    return this.listByVideo(videoId);
  }
}

class NoteRepository {
  create(userId: string, input: { videoId: string; timestamp: number; content: string }) {
    return prisma.note.create({
      data: {
        userId,
        videoId: input.videoId,
        timestamp: input.timestamp,
        content: input.content
      }
    });
  }

  listByVideo(userId: string, videoId: string) {
    return prisma.note.findMany({
      where: {
        userId,
        videoId
      },
      orderBy: {
        timestamp: "asc"
      }
    });
  }

  findOwnedById(userId: string, id: string) {
    return prisma.note.findFirst({
      where: {
        id,
        userId
      }
    });
  }

  update(id: string, content: string) {
    return prisma.note.update({
      where: { id },
      data: { content }
    });
  }

  delete(id: string) {
    return prisma.note.delete({
      where: { id }
    });
  }
}

class AiRepository {
  listFlashcardsByVideo(userId: string, videoId: string) {
    return prisma.flashcard.findMany({
      where: {
        userId,
        videoId
      },
      include: {
        schedule: true
      },
      orderBy: {
        createdAt: "desc"
      }
    });
  }

  async replaceAiFlashcards(
    userId: string,
    videoId: string,
    flashcards: Array<{ question: string; answer: string }>
  ) {
    await prisma.flashcard.deleteMany({
      where: {
        userId,
        videoId,
        source: FlashcardSource.AI
      }
    });

    return prisma.$transaction(
      flashcards.map((flashcard) =>
        prisma.flashcard.create({
          data: {
            userId,
            videoId,
            question: flashcard.question,
            answer: flashcard.answer,
            source: FlashcardSource.AI
          }
        })
      )
    );
  }

  listQuizByVideo(videoId: string) {
    return prisma.quiz.findMany({
      where: { videoId }
    });
  }

  async replaceQuiz(
    videoId: string,
    quiz: Array<{ question: string; options: string[]; correctAnswer: string; explanation: string }>
  ) {
    await prisma.quiz.deleteMany({
      where: { videoId }
    });

    return prisma.$transaction(
      quiz.map((item) =>
        prisma.quiz.create({
          data: {
            videoId,
            question: item.question,
            options: item.options,
            correctAnswer: item.correctAnswer,
            explanation: item.explanation
          }
        })
      )
    );
  }
}

class ReviewRepository {
  createInitialSchedules(flashcardIds: string[]) {
    return prisma.reviewSchedule.createMany({
      data: flashcardIds.map((flashcardId) => ({
        flashcardId,
        nextReviewDate: new Date(),
        intervalDays: 1,
        easeFactor: 2.5
      })),
      skipDuplicates: true
    });
  }

  countDue(userId: string) {
    return prisma.reviewSchedule.count({
      where: {
        nextReviewDate: {
          lte: new Date()
        },
        flashcard: {
          userId
        }
      }
    });
  }

  listDue(userId: string) {
    return prisma.reviewSchedule.findMany({
      where: {
        nextReviewDate: {
          lte: new Date()
        },
        flashcard: {
          userId
        }
      },
      include: {
        flashcard: {
          include: {
            video: {
              include: {
                course: {
                  select: {
                    id: true,
                    title: true
                  }
                }
              }
            }
          }
        }
      },
      orderBy: {
        nextReviewDate: "asc"
      }
    });
  }

  findOwnedSchedule(userId: string, flashcardId: string) {
    return prisma.reviewSchedule.findFirst({
      where: {
        flashcardId,
        flashcard: {
          userId
        }
      },
      include: {
        flashcard: true
      }
    });
  }

  update(id: string, data: { nextReviewDate: Date; intervalDays: number; easeFactor: number }) {
    return prisma.reviewSchedule.update({
      where: { id },
      data
    });
  }
}

class AuthService {
  constructor(private readonly repository: AuthRepository) {}

  async register(input: z.infer<typeof registerSchema>) {
    const email = input.email.toLowerCase();
    const existingUser = await this.repository.findByEmail(email);

    if (existingUser) {
      throw new ApiError(409, "An account with this email already exists");
    }

    const passwordHash = await hashPassword(input.password);
    const user = await this.repository.createUser(email, passwordHash);

    return {
      token: signAccessToken({
        id: user.id,
        email: user.email
      }),
      user
    };
  }

  async login(input: z.infer<typeof loginSchema>) {
    const email = input.email.toLowerCase();
    const user = await this.repository.findByEmail(email);

    if (!user) {
      throw new ApiError(401, "Invalid email or password");
    }

    const isPasswordValid = await comparePassword(input.password, user.passwordHash);

    if (!isPasswordValid) {
      throw new ApiError(401, "Invalid email or password");
    }

    return {
      token: signAccessToken({
        id: user.id,
        email: user.email
      }),
      user: {
        id: user.id,
        email: user.email,
        createdAt: user.createdAt
      }
    };
  }
}

class CourseService {
  constructor(
    private readonly courseRepository: CourseRepository,
    private readonly reviewRepository: ReviewRepository,
    private readonly videoRepository: VideoRepository
  ) {}

  private mapCourse(course: Awaited<ReturnType<CourseRepository["listForUser"]>>[number]) {
    const videoCount = course.videos.length;
    const completedVideos = course.videos.filter((video) => video.progress[0]?.isCompleted).length;
    const watchedSeconds = course.videos.reduce(
      (total, video) => total + (video.progress[0]?.watchedSeconds ?? 0),
      0
    );

    return {
      id: course.id,
      title: course.title,
      youtubeUrl: course.youtubeUrl,
      thumbnail: course.thumbnail,
      createdAt: course.createdAt,
      videoCount,
      completedVideos,
      watchedSeconds,
      progressPercentage: videoCount ? Math.round((completedVideos / videoCount) * 100) : 0,
      videos: course.videos.map((video) => ({
        id: video.id,
        title: video.title,
        duration: video.duration,
        orderIndex: video.orderIndex,
        watchedSeconds: video.progress[0]?.watchedSeconds ?? 0,
        isCompleted: video.progress[0]?.isCompleted ?? false
      }))
    };
  }

  async importCourse(userId: string, url: string) {
    const existing = await this.courseRepository.findByUserAndUrl(userId, url);

    if (existing) {
      return this.mapCourse({
        ...existing,
        videos: existing.videos.map((video) => ({
          ...video,
          progress: []
        }))
      });
    }

    const parsed = parseYoutubeUrl(url);
    const metadata =
      parsed.kind === "playlist"
        ? await fetchPlaylistMetadata(parsed.playlistId)
        : await fetchVideoMetadata(parsed.videoId);

    const course = await this.courseRepository.createImportedCourse({
      userId,
      title: metadata.courseTitle,
      youtubeUrl: url,
      thumbnail: metadata.thumbnail,
      videos: metadata.videos
    });

    return this.mapCourse({
      ...course,
      videos: course.videos.map((video) => ({
        ...video,
        progress: []
      }))
    });
  }

  async listCourses(userId: string) {
    const courses = await this.courseRepository.listForUser(userId);
    return courses.map((course) => this.mapCourse(course));
  }

  async getCourse(userId: string, courseId: string) {
    const course = await this.courseRepository.getDetailedCourse(userId, courseId);

    if (!course) {
      throw new ApiError(404, "Course not found");
    }

    return this.mapCourse(course);
  }

  async getOverview(userId: string) {
    const [courseCount, completedVideos, watchedAggregate, dueReviews, recentCourses] = await Promise.all([
      this.courseRepository.countForUser(userId),
      this.videoRepository.countCompleted(userId),
      this.videoRepository.sumWatchedSeconds(userId),
      this.reviewRepository.countDue(userId),
      this.listCourses(userId)
    ]);

    return {
      stats: {
        courseCount,
        completedVideos,
        watchedHours: Number(((watchedAggregate._sum.watchedSeconds ?? 0) / 3600).toFixed(1)),
        dueReviews
      },
      recentCourses: recentCourses.slice(0, 4)
    };
  }
}

class SubtitleService {
  constructor(
    private readonly videoRepository: VideoRepository,
    private readonly subtitleRepository: SubtitleRepository
  ) {}

  async getSubtitles(userId: string, videoId: string, forceRefresh = false) {
    const video = await this.videoRepository.requireScopedVideo(userId, videoId);
    const cacheKey = `video:${videoId}:subtitles`;
    const cached = !forceRefresh ? await getCachedJson<Awaited<ReturnType<SubtitleRepository["listByVideo"]>>>(cacheKey) : null;

    if (cached?.length) {
      return cached;
    }

    const stored = await this.subtitleRepository.listByVideo(videoId);

    if (!forceRefresh && stored.length) {
      await setCachedJson(cacheKey, stored, 60 * 60 * 24);
      return stored;
    }

    try {
      const fetched = await fetchYoutubeSubtitles(video.youtubeVideoId);
      const translated = await translateSubtitlesToVietnamese(fetched);
      const refreshed = await this.subtitleRepository.replaceForVideo(videoId, translated);

      await setCachedJson(cacheKey, refreshed, 60 * 60 * 24);
      return refreshed;
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 422) {
        logger.warn(
          {
            videoId,
            youtubeVideoId: video.youtubeVideoId,
            error: error.details
          },
          "YouTube subtitles unavailable, trying speech transcription fallback"
        );

        try {
          const transcribed = await transcribeYoutubeAudio(video.youtubeVideoId);
          const refreshed = await this.subtitleRepository.replaceForVideo(videoId, transcribed);

          await setCachedJson(cacheKey, refreshed, 60 * 60 * 24);
          return refreshed;
        } catch (transcriptionError) {
          logger.error(
            {
              videoId,
              youtubeVideoId: video.youtubeVideoId,
              error: transcriptionError
            },
            "Speech transcription fallback failed"
          );

          if (stored.length) {
            await setCachedJson(cacheKey, stored, 60 * 10);
          }
          return stored;
        }
      }

      throw error;
    }
  }
}

class VideoService {
  constructor(private readonly videoRepository: VideoRepository) {}

  async getWorkspace(userId: string, videoId: string) {
    const video = await this.videoRepository.requireScopedVideo(userId, videoId);

    return {
      id: video.id,
      title: video.title,
      duration: video.duration,
      youtubeVideoId: video.youtubeVideoId,
      orderIndex: video.orderIndex,
      course: {
        id: video.course.id,
        title: video.course.title,
        thumbnail: video.course.thumbnail
      },
      progress: video.progress[0] ?? {
        watchedSeconds: 0,
        isCompleted: false
      },
      lessonMap: video.course.videos
    };
  }

  async trackProgress(
    userId: string,
    input: z.infer<typeof progressSchema>
  ) {
    const video = await this.videoRepository.requireScopedVideo(userId, input.videoId);
    const completedThreshold = video.duration > 0 ? input.watchedSeconds >= video.duration * 0.9 : false;

    return this.videoRepository.upsertProgress({
      userId,
      videoId: input.videoId,
      watchedSeconds: input.watchedSeconds,
      isCompleted: input.isCompleted || completedThreshold
    });
  }
}

class NoteService {
  constructor(
    private readonly noteRepository: NoteRepository,
    private readonly videoRepository: VideoRepository
  ) {}

  async create(userId: string, input: z.infer<typeof noteCreateSchema>) {
    await this.videoRepository.requireScopedVideo(userId, input.videoId);
    return this.noteRepository.create(userId, input);
  }

  async list(userId: string, videoId: string) {
    await this.videoRepository.requireScopedVideo(userId, videoId);
    return this.noteRepository.listByVideo(userId, videoId);
  }

  async update(userId: string, noteId: string, content: string) {
    const note = await this.noteRepository.findOwnedById(userId, noteId);
    if (!note) {
      throw new ApiError(404, "Note not found");
    }

    return this.noteRepository.update(noteId, content);
  }

  async delete(userId: string, noteId: string) {
    const note = await this.noteRepository.findOwnedById(userId, noteId);
    if (!note) {
      throw new ApiError(404, "Note not found");
    }

    await this.noteRepository.delete(noteId);
    return {
      deleted: true
    };
  }
}

class AiService {
  constructor(
    private readonly videoRepository: VideoRepository,
    private readonly subtitleService: SubtitleService,
    private readonly aiRepository: AiRepository,
    private readonly reviewRepository: ReviewRepository
  ) {}

  async createSummary(userId: string, videoId: string) {
    const video = await this.videoRepository.requireScopedVideo(userId, videoId);
    const subtitles = await this.subtitleService.getSubtitles(userId, videoId);

    return cacheGetOrSet(`ai:summary:${videoId}`, 60 * 60 * 24, () =>
      generateSummary(video.title, subtitles)
    );
  }

  async createFlashcards(userId: string, videoId: string, count: number) {
    const existing = await this.aiRepository.listFlashcardsByVideo(userId, videoId);
    if (existing.length >= count) {
      return existing.slice(0, count);
    }

    const video = await this.videoRepository.requireScopedVideo(userId, videoId);
    const subtitles = await this.subtitleService.getSubtitles(userId, videoId);
    const generated = await generateFlashcards(video.title, count, subtitles);
    const flashcards = await this.aiRepository.replaceAiFlashcards(userId, videoId, generated);

    await this.reviewRepository.createInitialSchedules(flashcards.map((flashcard) => flashcard.id));

    return this.aiRepository.listFlashcardsByVideo(userId, videoId);
  }

  async createQuiz(userId: string, videoId: string, count: number) {
    await this.videoRepository.requireScopedVideo(userId, videoId);
    const existing = await this.aiRepository.listQuizByVideo(videoId);
    if (existing.length >= count) {
      return existing.slice(0, count);
    }

    const video = await this.videoRepository.requireScopedVideo(userId, videoId);
    const subtitles = await this.subtitleService.getSubtitles(userId, videoId);
    const quiz = await generateQuiz(video.title, count, subtitles);

    return this.aiRepository.replaceQuiz(videoId, quiz);
  }
}

class ReviewService {
  constructor(private readonly reviewRepository: ReviewRepository) {}

  async listDue(userId: string) {
    const dueItems = await this.reviewRepository.listDue(userId);

    return dueItems.map((item) => ({
      id: item.id,
      nextReviewDate: item.nextReviewDate,
      intervalDays: item.intervalDays,
      easeFactor: item.easeFactor,
      flashcard: {
        id: item.flashcard.id,
        question: item.flashcard.question,
        answer: item.flashcard.answer,
        source: item.flashcard.source,
        video: item.flashcard.video
          ? {
              id: item.flashcard.video.id,
              title: item.flashcard.video.title,
              course: item.flashcard.video.course
            }
          : null
      }
    }));
  }

  async applyFeedback(userId: string, flashcardId: string, rating: number) {
    const schedule = await this.reviewRepository.findOwnedSchedule(userId, flashcardId);

    if (!schedule) {
      throw new ApiError(404, "Review schedule not found");
    }

    const update = getReviewScheduleUpdate(schedule.intervalDays, rating);
    const nextEaseFactor = Math.min(2.8, Math.max(1.3, schedule.easeFactor + update.easeFactorDelta));

    return this.reviewRepository.update(schedule.id, {
      nextReviewDate: update.nextReviewDate,
      intervalDays: update.intervalDays,
      easeFactor: Number(nextEaseFactor.toFixed(2))
    });
  }
}

const authService = new AuthService(new AuthRepository());
const courseService = new CourseService(
  new CourseRepository(),
  new ReviewRepository(),
  new VideoRepository()
);
const subtitleService = new SubtitleService(new VideoRepository(), new SubtitleRepository());
const videoService = new VideoService(new VideoRepository());
const noteService = new NoteService(new NoteRepository(), new VideoRepository());
const aiService = new AiService(
  new VideoRepository(),
  subtitleService,
  new AiRepository(),
  new ReviewRepository()
);
const reviewService = new ReviewService(new ReviewRepository());

const authRouter = Router();
authRouter.post(
  "/register",
  validate(registerSchema),
  asyncHandler(async (req, res) => {
    const data = await authService.register(req.body);
    res.status(201).json({ data });
  })
);
authRouter.post(
  "/login",
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const data = await authService.login(req.body);
    res.json({ data });
  })
);

const dashboardRouter = Router();
dashboardRouter.use(authenticate);
dashboardRouter.get(
  "/overview",
  asyncHandler(async (req, res) => {
    const data = await courseService.getOverview((req as AuthenticatedRequest).user.id);
    res.json({ data });
  })
);

const coursesRouter = Router();
coursesRouter.use(authenticate);
coursesRouter.post(
  "/import",
  validate(importCourseSchema),
  asyncHandler(async (req, res) => {
    const data = await courseService.importCourse((req as AuthenticatedRequest).user.id, req.body.url);
    res.status(201).json({ data });
  })
);
coursesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const data = await courseService.listCourses((req as AuthenticatedRequest).user.id);
    res.json({ data });
  })
);
coursesRouter.get(
  "/:courseId",
  validate(courseParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const data = await courseService.getCourse(
      (req as AuthenticatedRequest).user.id,
      req.params.courseId
    );
    res.json({ data });
  })
);

const videosRouter = Router();
videosRouter.use(authenticate);
videosRouter.get(
  "/:id",
  validate(videoParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const data = await videoService.getWorkspace((req as AuthenticatedRequest).user.id, req.params.id);
    res.json({ data });
  })
);
videosRouter.get(
  "/:id/subtitles",
  validate(videoParamsSchema, "params"),
  validate(forceRefreshSchema, "query"),
  asyncHandler(async (req, res) => {
    const data = await subtitleService.getSubtitles(
      (req as AuthenticatedRequest).user.id,
      req.params.id,
      req.query.forceRefresh === "true"
    );
    res.json({ data });
  })
);

const progressRouter = Router();
progressRouter.use(authenticate);
progressRouter.post(
  "/",
  validate(progressSchema),
  asyncHandler(async (req, res) => {
    const data = await videoService.trackProgress((req as AuthenticatedRequest).user.id, req.body);
    res.json({ data });
  })
);

const notesRouter = Router();
notesRouter.use(authenticate);
notesRouter.post(
  "/",
  validate(noteCreateSchema),
  asyncHandler(async (req, res) => {
    const data = await noteService.create((req as AuthenticatedRequest).user.id, req.body);
    res.status(201).json({ data });
  })
);
notesRouter.get(
  "/:videoId",
  validate(noteVideoParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const data = await noteService.list((req as AuthenticatedRequest).user.id, req.params.videoId);
    res.json({ data });
  })
);
notesRouter.patch(
  "/:id",
  validate(noteParamsSchema, "params"),
  validate(noteUpdateSchema),
  asyncHandler(async (req, res) => {
    const data = await noteService.update(
      (req as AuthenticatedRequest).user.id,
      req.params.id,
      req.body.content
    );
    res.json({ data });
  })
);
notesRouter.delete(
  "/:id",
  validate(noteParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const data = await noteService.delete((req as AuthenticatedRequest).user.id, req.params.id);
    res.json({ data });
  })
);

const aiRouter = Router();
aiRouter.use(authenticate);
aiRouter.post(
  "/summary",
  validate(aiSchema),
  asyncHandler(async (req, res) => {
    const data = await aiService.createSummary((req as AuthenticatedRequest).user.id, req.body.videoId);
    res.json({ data });
  })
);
aiRouter.post(
  "/flashcards",
  validate(aiSchema),
  asyncHandler(async (req, res) => {
    const data = await aiService.createFlashcards(
      (req as AuthenticatedRequest).user.id,
      req.body.videoId,
      req.body.count ?? 8
    );
    res.json({ data });
  })
);
aiRouter.post(
  "/quiz",
  validate(aiSchema),
  asyncHandler(async (req, res) => {
    const data = await aiService.createQuiz(
      (req as AuthenticatedRequest).user.id,
      req.body.videoId,
      req.body.count ?? 5
    );
    res.json({ data });
  })
);

const reviewRouter = Router();
reviewRouter.use(authenticate);
reviewRouter.get(
  "/due",
  asyncHandler(async (req, res) => {
    const data = await reviewService.listDue((req as AuthenticatedRequest).user.id);
    res.json({ data });
  })
);
reviewRouter.post(
  "/:flashcardId/feedback",
  validate(reviewParamsSchema, "params"),
  validate(reviewFeedbackSchema),
  asyncHandler(async (req, res) => {
    const data = await reviewService.applyFeedback(
      (req as AuthenticatedRequest).user.id,
      req.params.flashcardId,
      req.body.rating
    );
    res.json({ data });
  })
);

const healthRouter = Router();
healthRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const services = await getHealthSnapshot();
    res.json({
      data: {
        status: "ok",
        checkedAt: new Date().toISOString(),
        services
      }
    });
  })
);

const utilityRouter = Router();
utilityRouter.get(
  "/time/:seconds",
  asyncHandler(async (req, res) => {
    const seconds = Number(req.params.seconds ?? 0);
    res.json({
      data: {
        label: formatSeconds(seconds)
      }
    });
  })
);

export const registerModules = (app: Express) => {
  app.use("/api/health", healthRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/courses", coursesRouter);
  app.use("/api/videos", videosRouter);
  app.use("/api/progress", progressRouter);
  app.use("/api/notes", notesRouter);
  app.use("/api/ai", aiRouter);
  app.use("/api/review", reviewRouter);
  app.use("/api/utils", utilityRouter);
};
