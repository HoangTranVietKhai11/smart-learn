# SmartLearn API

Base URL: `http://localhost:4000/api`

All protected routes require:

```http
Authorization: Bearer <jwt>
```

## Auth

### `POST /auth/register`

```json
{
  "email": "learner@example.com",
  "password": "StrongPassword123!"
}
```

### `POST /auth/login`

```json
{
  "email": "learner@example.com",
  "password": "StrongPassword123!"
}
```

## Dashboard

### `GET /dashboard/overview`

Returns course count, completed video count, due review count, watch time, and recent courses.

## Courses

### `POST /courses/import`

Imports a YouTube video or playlist.

```json
{
  "url": "https://www.youtube.com/watch?v=abc123"
}
```

### `GET /courses`

Returns all courses for the authenticated user with thumbnail, video count, progress, and latest activity.

### `GET /courses/:courseId`

Returns the course details and ordered video list.

## Videos

### `GET /videos/:id`

Returns video metadata, course info, and current user progress.

### `GET /videos/:id/subtitles`

Fetches subtitles from cache or storage, and automatically syncs missing subtitles from YouTube.

Query params:

- `forceRefresh=true`: re-fetch transcript and translation

### `POST /progress`

```json
{
  "videoId": "uuid",
  "watchedSeconds": 324,
  "isCompleted": false
}
```

## Notes

### `POST /notes`

```json
{
  "videoId": "uuid",
  "timestamp": 125,
  "content": "This explains the event loop really clearly."
}
```

### `GET /notes/:videoId`

Lists notes for the authenticated user and a specific video.

### `PATCH /notes/:id`

```json
{
  "content": "Updated note"
}
```

### `DELETE /notes/:id`

Deletes a note owned by the authenticated user.

## AI

### `POST /ai/summary`

```json
{
  "videoId": "uuid"
}
```

### `POST /ai/flashcards`

```json
{
  "videoId": "uuid",
  "count": 8
}
```

### `POST /ai/quiz`

```json
{
  "videoId": "uuid",
  "count": 5
}
```

## Review

### `GET /review/due`

Returns flashcards that are due for review ordered by next review date.

### `POST /review/:flashcardId/feedback`

```json
{
  "rating": 3
}
```

Ratings:

- `1`: reset to 1 day
- `2`: keep the same interval step
- `3`: move forward one interval step
- `4`: move forward two interval steps

## Health

### `GET /health`

Returns API status and dependency health metadata.

