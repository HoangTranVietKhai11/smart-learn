import compression from "compression";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import pinoHttp from "pino-http";

import {
  createRateLimiter,
  env,
  errorHandler,
  frontendOrigins,
  logger,
  notFoundHandler
} from "./config";
import { prisma, redis } from "./platform";
import { registerModules } from "./modules";

const app = express();

app.disable("x-powered-by");
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }

      callback(null, frontendOrigins.includes(origin));
    },
    credentials: true
  })
);
app.use(helmet());
app.use(compression());
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(
  pinoHttp({
    logger
  })
);
app.use(createRateLimiter());

app.get("/", (_req, res) => {
  res.json({
    name: "SmartLearn Backend",
    status: "ok"
  });
});

registerModules(app);
app.use(notFoundHandler);
app.use(errorHandler);

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, "SmartLearn backend listening");
});

const shutdown = async () => {
  logger.info("Shutting down server");
  server.close(async () => {
    await prisma.$disconnect();
    if (redis.status !== "end") {
      await redis.quit();
    }
    process.exit(0);
  });
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
