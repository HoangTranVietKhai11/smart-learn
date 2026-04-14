import "dotenv/config";

import bcrypt from "bcryptjs";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import rateLimit from "express-rate-limit";
import jwt from "jsonwebtoken";
import pino from "pino";
import { z, type ZodTypeAny } from "zod";

const optionalString = () =>
  z.preprocess((value) => (value === "" ? undefined : value), z.string().optional());

const optionalUrl = () =>
  z.preprocess((value) => (value === "" ? undefined : value), z.string().url().optional());

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16),
  JWT_EXPIRES_IN: z.string().default("7d"),
  OPENAI_API_KEY: optionalString(),
  OPENAI_BASE_URL: optionalUrl(),
  OPENAI_MODEL: z.string().default("gpt-4.1-mini"),
  OPENAI_TRANSCRIPTION_MODEL: z.string().default("gpt-4o-mini-transcribe"),
  GROQ_API_KEY: optionalString(),
  GROQ_MODEL: z.string().default("openai/gpt-oss-20b"),
  GROQ_TRANSCRIPTION_MODEL: z.string().default("whisper-large-v3-turbo"),
  YOUTUBE_API_KEY: optionalString(),
  FRONTEND_URL: z.string().default("http://localhost:3000"),
  API_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
  API_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000)
});

export const env = envSchema.parse({
  NODE_ENV: process.env.NODE_ENV,
  PORT: process.env.PORT ?? process.env.BACKEND_PORT,
  DATABASE_URL: process.env.DATABASE_URL,
  REDIS_URL: process.env.REDIS_URL,
  JWT_SECRET: process.env.JWT_SECRET,
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  OPENAI_BASE_URL: process.env.OPENAI_BASE_URL,
  OPENAI_MODEL: process.env.OPENAI_MODEL,
  OPENAI_TRANSCRIPTION_MODEL: process.env.OPENAI_TRANSCRIPTION_MODEL,
  GROQ_API_KEY: process.env.GROQ_API_KEY,
  GROQ_MODEL: process.env.GROQ_MODEL,
  GROQ_TRANSCRIPTION_MODEL: process.env.GROQ_TRANSCRIPTION_MODEL,
  YOUTUBE_API_KEY: process.env.YOUTUBE_API_KEY,
  FRONTEND_URL: process.env.FRONTEND_URL,
  API_RATE_LIMIT_MAX: process.env.API_RATE_LIMIT_MAX,
  API_RATE_LIMIT_WINDOW_MS: process.env.API_RATE_LIMIT_WINDOW_MS
});

export const frontendOrigins = env.FRONTEND_URL.split(",")
  .map((value) => value.trim())
  .filter(Boolean);

export const logger = pino({
  name: "smartlearn-backend",
  level: env.NODE_ENV === "production" ? "info" : "debug"
});

export class ApiError extends Error {
  statusCode: number;
  details?: unknown;

  constructor(statusCode: number, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.details = details;
  }
}

export type AuthUser = {
  id: string;
  email: string;
};

export type AuthenticatedRequest = Request & {
  user: AuthUser;
};

export const asyncHandler =
  (
    handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
  ): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };

export const validate =
  (schema: ZodTypeAny, source: "body" | "params" | "query" = "body"): RequestHandler =>
  (req, _res, next) => {
    const result = schema.safeParse(req[source]);

    if (!result.success) {
      return next(new ApiError(400, "Validation failed", result.error.flatten()));
    }

    (req as unknown as Record<string, unknown>)[source] = result.data;
    return next();
  };

export const authenticate: RequestHandler = (req, _res, next) => {
  const header = req.headers.authorization;

  if (!header?.startsWith("Bearer ")) {
    return next(new ApiError(401, "Missing or invalid authorization header"));
  }

  const token = header.replace("Bearer ", "");

  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as AuthUser;
    (req as AuthenticatedRequest).user = {
      id: payload.id,
      email: payload.email
    };
    return next();
  } catch (error) {
    return next(new ApiError(401, "Invalid or expired token", error));
  }
};

export const createRateLimiter = () =>
  rateLimit({
    windowMs: env.API_RATE_LIMIT_WINDOW_MS,
    max: env.API_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: {
          message: "Too many requests. Please slow down and try again shortly."
        }
      });
    }
  });

export const hashPassword = (value: string) => bcrypt.hash(value, 10);
export const comparePassword = (value: string, hashed: string) => bcrypt.compare(value, hashed);

export const signAccessToken = (user: AuthUser) =>
  jwt.sign(user, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN
  });

export const notFoundHandler = (_req: Request, _res: Response, next: NextFunction) => {
  next(new ApiError(404, "Route not found"));
};

export const errorHandler = (
  error: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
) => {
  const apiError = error instanceof ApiError ? error : new ApiError(500, "Internal server error");

  if (!(error instanceof ApiError)) {
    logger.error({ error }, "Unhandled server error");
  }

  res.status(apiError.statusCode).json({
    error: {
      message: apiError.message,
      details: apiError.details
    }
  });
};
