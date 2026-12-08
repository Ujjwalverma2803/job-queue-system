# Distributed Job Queue System (Polyglot AI Edition)

A production-grade distributed job queue system built with **Node.js, TypeScript, Bull, Redis, PostgreSQL**, and a **Python FastAPI + LangGraph AI Worker** with a **React + SSE Observability Dashboard**. Features priority queuing, exponential backoff retry, dead letter queue, tiered rate limiting, stateful LangGraph agents (`Plan → Execute → Verify`) with PostgreSQL checkpointing, and live Server-Sent Events (SSE) streaming.

## Live Demo

- **Dashboard & API Service:** https://job-queue-api-wuz7.onrender.com
- **API Health:** https://job-queue-api-wuz7.onrender.com/health

---

## Polyglot Architecture
```
[React Dashboard UI (:5173)]
       │  POST /api/jobs  +  GET /api/jobs/:id/stream (SSE)
       ▼
[Node.js / TypeScript API (:3000)]
  ├── API Key Auth & Tiered RBAC (free vs premium)
  ├── Redis Sliding-Window Rate Limiter
  └── Bull Priority Queues (email, image, report, ai_report)
       │
       ▼
[Node.js Bull Worker (:3002)]
  ├── Exponential Backoff Retries (3 attempts) & DLQ
  └── Dispatches ai_report jobs via HTTP ──▶ [Python FastAPI + LangGraph AI Worker (:8000)]
                                                 ├── State Machine: Plan → Execute → Verify
                                                 ├── PostgreSQL Checkpointer (Resumable state)
                                                 ├── Tools: Web Search & URL Fetch
                                                 ├── Redis Pub/Sub (Streams live SSE events)
                                                 └── Optional Langfuse Tracing + Pytest Evals
```

---

## Features

- Priority queues — high, medium, low
- Exponential backoff retry — 3 attempts with 2s, 4s, 8s delays
- Dead letter queue (DLQ) with one-click `POST /api/jobs/:id/retry` recovery
- Tiered rate limiting & high-priority gating (`premium` tier only)
- **Polyglot AI Worker (`ai_report`)** — Python FastAPI + LangGraph (`Plan → Execute → Verify`) with Gemini structured outputs (and deterministic Demo Fallback when `GEMINI_API_KEY` is omitted)
- **PostgreSQL Checkpointing** — resumable LangGraph agent state stored in Postgres
- **Live SSE Streaming** — real-time node-by-node progress via Redis Pub/Sub (`GET /api/jobs/:id/stream`)
- **Observability Dashboard UI** — React control plane to submit jobs, watch live agent steps, inspect results, and retry DLQ jobs
- **Automated Eval Suite** — `pytest evals/test_agent.py` for schema and retry verification
- Four job types — `ai_report`, `report`, `image`, `email`
- Fully containerized with Docker Compose (`api`, `worker`, `ai-worker`, `ui`, `postgres`, `redis`, `bullboard`)

---

## Tech Stack

| Component | Technology |
|---|---|
| API & Queue Control Plane | Node.js, TypeScript, Express, Bull |
| AI Worker & Agent | Python 3.12, FastAPI, LangGraph, Gemini API |
| Frontend Dashboard | React, TypeScript, Vite |
| Message Broker & Streaming | Redis (Bull queues, Sliding-Window Rate Limit, Pub/Sub SSE) |
| Database & Checkpointer | PostgreSQL (`jobs`, `users`, LangGraph checkpoints) |
| Observability & Evals | Langfuse (optional), Pytest, BullBoard |
| Deployment | Render, Docker + Docker Compose, GitHub Actions |

---

## API Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | /health | None | Health check (Postgres, Redis, AI Worker) |
| POST | /api/jobs | API Key | Submit a new job (`ai_report`, `report`, `image`, `email`) |
| GET | /api/jobs | API Key | List all jobs with filters |
| GET | /api/jobs/:id | API Key | Get job status and result |
| GET | /api/jobs/:id/stream | API Key / `?api_key=` | Live SSE stream of job & LangGraph node progress |
| POST | /api/jobs/:id/retry | API Key | Re-queue a failed/cancelled job from DLQ |
| DELETE | /api/jobs/:id | API Key | Cancel a pending job |
| GET | /api/stats | API Key | Queue statistics breakdown |

---

## Authentication

Pass your API key in every request header:
```
x-api-key: your-api-key-here
```

| Tier | API Key | Rate Limit | High Priority |
|---|---|---|---|
| Free | free-api-key-123 | 20 req/min | No |
| Premium | premium-api-key-456 | 200 req/min | Yes |

---

## Job Types and Payloads

### Email Job
```json
{
  "type": "email",
  "priority": "medium",
  "payload": {
    "to": "user@example.com",
    "subject": "Hello World",
    "body": "Email content here"
  }
}
```

### Image Processing Job
```json
{
  "type": "image",
  "priority": "low",
  "payload": {
    "url": "https://example.com/photo.jpg",
    "operations": ["resize", "compress"]
  }
}
```

### Report Generation Job
```json
{
  "type": "report",
  "priority": "high",
  "payload": {
    "report_type": "monthly",
    "date_range": "2026-06",
    "filters": {}
  }
}
```

---

## Priority System

| Priority | Processing Order | Available To |
|---|---|---|
| high | First (Bull priority 1) | Premium tier only |
| medium | Default (Bull priority 5) | All tiers |
| low | Last (Bull priority 10) | All tiers |

---

## Retry and Dead Letter Queue

```
Job fails on attempt 1
      ↓
Wait 2 seconds (exponential backoff)
      ↓
Retry attempt 2
      ↓
Wait 4 seconds
      ↓
Retry attempt 3
      ↓
All attempts exhausted
      ↓
Job marked as failed — moved to dead letter
      ↓
Status updated in PostgreSQL
```

---

## Job Lifecycle

```
submitted → pending → active → completed
                   ↓
                failed (retried up to 3x)
                   ↓
              dead letter (all attempts exhausted)

pending → cancelled (via DELETE /api/jobs/:id)
```

---

## Quick Start

### Prerequisites
- Docker Desktop
- Node.js 18+

### Run Locally

```bash
git clone https://github.com/Ujjwalverma2803/job-queue-system
cd job-queue-system
cp .env.example .env
docker-compose up --build
```

### Services Available At
- **API:** http://localhost:3000
- **Bull Board Dashboard:** http://localhost:3001
- **Worker:** processing jobs in background

### Environment Variables

| Variable | Description |
|---|---|
| DATABASE_URL | PostgreSQL connection string |
| REDIS_URL | Redis connection string |
| JWT_SECRET | Secret for future JWT auth |
| NODE_ENV | development or production |
| API_PORT | API server port (default 3000) |
| WORKER_CONCURRENCY | Jobs processed simultaneously per queue |

---

## Example API Calls

### Submit an email job

```bash
curl -X POST https://job-queue-api-wuz7.onrender.com/api/jobs \
  -H "Content-Type: application/json" \
  -H "x-api-key: free-api-key-123" \
  -d '{
    "type": "email",
    "payload": {
      "to": "test@gmail.com",
      "subject": "Hello",
      "body": "Test email"
    }
  }'
```

### Check job status

```bash
curl https://job-queue-api-wuz7.onrender.com/api/jobs/JOB_ID \
  -H "x-api-key: free-api-key-123"
```

### Get queue statistics

```bash
curl https://job-queue-api-wuz7.onrender.com/api/stats \
  -H "x-api-key: free-api-key-123"
```

### Submit high priority job (premium only)

```bash
curl -X POST https://job-queue-api-wuz7.onrender.com/api/jobs \
  -H "Content-Type: application/json" \
  -H "x-api-key: premium-api-key-456" \
  -d '{
    "type": "report",
    "priority": "high",
    "payload": {
      "report_type": "monthly",
      "date_range": "2026-06"
    }
  }'
```

### Cancel a pending job

```bash
curl -X DELETE https://job-queue-api-wuz7.onrender.com/api/jobs/JOB_ID \
  -H "x-api-key: free-api-key-123"
```

---

## Project Structure

```
job-queue-system/
├── docker-compose.yml
├── .env.example
├── README.md
├── database/
│   └── init.sql
├── .github/
│   └── workflows/
│       └── deploy.yml
├── services/
│   ├── api/
│   │   ├── Dockerfile
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── server.ts
│   │       ├── app.ts
│   │       ├── routes/
│   │       │   ├── jobs.ts
│   │       │   └── health.ts
│   │       ├── middleware/
│   │       │   ├── auth.ts
│   │       │   ├── rateLimit.ts
│   │       │   └── errorHandler.ts
│   │       ├── config/
│   │       │   ├── db.ts
│   │       │   ├── queue.ts
│   │       │   └── redis.ts
│   │       └── utils/
│   │           └── logger.ts
│   └── worker/
│       ├── Dockerfile
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
│           ├── worker.ts
│           ├── processors/
│           │   ├── emailProcessor.ts
│           │   ├── imageProcessor.ts
│           │   └── reportProcessor.ts
│           ├── config/
│           │   ├── db.ts
│           │   ├── queue.ts
│           │   └── redis.ts
│           └── utils/
│               └── logger.ts
└── tests/
    └── jobs.test.ts
```

---

## Deployment

### Production Stack

- **API Service** → Render (Web Service)
- **Worker Service** → Render (Web Service)
- **Database** → Supabase PostgreSQL
- **Message Broker** → Upstash Redis
- **CI/CD** → GitHub Actions

### Deploy Your Own

1. Fork this repo
2. Create accounts on Render, Supabase, Upstash
3. Create PostgreSQL on Supabase — run `database/init.sql`
4. Create Redis on Upstash
5. Deploy `services/api` as Web Service on Render
6. Deploy `services/worker` as Web Service on Render
7. Add environment variables in Render dashboard
8. Both services deploy automatically on every push

---
