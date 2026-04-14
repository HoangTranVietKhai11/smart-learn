# SmartLearn AI Platform

SmartLearn is a production-oriented AI learning platform that turns YouTube videos and playlists into structured learning experiences with subtitles, notes, AI study tools, and spaced repetition review.

## What is included

- `apps/backend`: Express + Prisma + PostgreSQL + Redis + Groq/OpenAI-compatible AI backend
- `apps/web`: Next.js + TailwindCSS frontend
- `apps/extension`: Chrome extension for saving the current YouTube video into the app
- `docs/API.md`: API contract and request examples

## Core capabilities

- JWT authentication with bcrypt password hashing
- YouTube video and playlist import using the YouTube Data API
- Transcript ingestion and EN -> VI translation
- Automatic speech-to-text fallback when a YouTube video has no public subtitles
- Timestamp-based note taking
- AI summary, flashcard, and quiz generation
- Spaced repetition review with `1 -> 3 -> 7 -> 14` day intervals
- Redis caching for subtitles and AI responses
- Dockerized local deployment

## Folder structure

```text
.
|-- apps
|   |-- backend
|   |   |-- prisma
|   |   `-- src
|   |-- extension
|   `-- web
|       `-- src
|-- docs
|   `-- API.md
|-- .env.example
|-- docker-compose.yml
`-- README.md
```

## Local development

1. Copy `.env.example` to `.env`.
2. Fill in `GROQ_API_KEY` or `OPENAI_API_KEY`, plus `YOUTUBE_API_KEY` and `JWT_SECRET`.
3. Optional: override `GROQ_TRANSCRIPTION_MODEL` or `OPENAI_TRANSCRIPTION_MODEL` if you want a different speech-to-text model than the default.
4. Start infrastructure and apps:

```bash
docker compose up --build
```

5. Backend runs on `http://localhost:4000`.
6. Web app runs on `http://localhost:3000`.

## Backend architecture

The backend follows a modular controller -> service -> repository flow:

- Controllers: Express route handlers, validation, auth boundaries
- Services: business rules, orchestration, caching, AI integration
- Repositories: Prisma data access

## Frontend experience

- Dark UI with a Notion-meets-Coursera feel
- Dashboard, course detail, video workspace, and review screen
- Zustand-powered auth state
- Responsive layouts and animated panels

## Chrome extension

The extension injects a `Save to App` button on YouTube watch pages. It sends the current video URL to the backend import endpoint using a stored API base URL and JWT token.

## Production notes

- Use managed PostgreSQL and Redis in production
- Rotate `JWT_SECRET` and store secrets in a vault
- Configure HTTPS and reverse proxying for the backend and web app
- Add background jobs for long-running subtitle translation and AI generation when scaling

## Deploy on Render

This repo now includes a root-level `render.yaml` Blueprint for:

- `smartlearn-api`: Docker web service for the backend
- `smartlearn-web`: Docker web service for the Next.js frontend
- `smartlearn-db`: managed PostgreSQL
- `smartlearn-cache`: Render Key Value (Redis-compatible)

Recommended flow:

1. Push this project to GitHub, GitLab, or Bitbucket.
2. In Render, choose `New -> Blueprint` and select the repo that contains `render.yaml`.
3. During the first sync, provide `OPENAI_API_KEY` or `GROQ_API_KEY`, plus `YOUTUBE_API_KEY`.
4. Wait for Render to finish provisioning the database, cache, backend, and web services.
5. Open the public site at your frontend `.onrender.com` URL.

Important notes:

- The Blueprint assumes the default public service URLs `https://smartlearn-api.onrender.com` and `https://smartlearn-web.onrender.com`.
- If Render assigns different public hostnames, update `NEXT_PUBLIC_API_URL` on the web service and `FRONTEND_URL` on the backend service after the first deploy.
- `FRONTEND_URL` now supports a comma-separated list, so you can allow both the Render URL and a custom domain without changing code.
- Free Render Postgres databases expire after 30 days, and free web services can spin down after inactivity, so upgrade before using this for real production traffic.
