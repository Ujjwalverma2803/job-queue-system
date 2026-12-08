import { Job } from "bull";
import pool from "../config/db";
import redis from "../config/redis";
import logger from "../utils/logger";

const AI_WORKER_URL = process.env.AI_WORKER_URL || "http://ai-worker:8000";
const AI_WORKER_TIMEOUT_MS = parseInt(
  process.env.AI_WORKER_TIMEOUT_MS || "120000",
  10,
);

async function publishEvent(
  jobId: string,
  stage: string,
  message: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  try {
    await redis.publish(
      `job:${jobId}:events`,
      JSON.stringify({
        job_id: jobId,
        stage,
        message,
        timestamp: new Date().toISOString(),
        ...extra,
      }),
    );
  } catch (err) {
    logger.warn(`Failed to publish Redis event for ${jobId}: ${err}`);
  }
}

export async function processAiReport(job: Job): Promise<object> {
  const { jobId, payload } = job.data;

  logger.info(`Processing ai_report job ${jobId}`);

  await pool.query(
    `UPDATE jobs SET status = 'active', started_at = NOW(),
     attempts = attempts + 1 WHERE id = $1`,
    [jobId],
  );

  await publishEvent(
    jobId,
    "dispatching",
    "Dispatching job to Python FastAPI + LangGraph AI Worker",
    { attempt: job.attemptsMade + 1 },
  );

  const topic = payload?.topic || payload?.query;
  if (!topic || typeof topic !== "string") {
    throw new Error("Missing required field: payload.topic");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), AI_WORKER_TIMEOUT_MS);

  try {
    const response = await fetch(`${AI_WORKER_URL}/execute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        job_id: jobId,
        payload,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(
        `AI worker returned HTTP ${response.status}: ${errorBody}`,
      );
    }

    const result = (await response.json()) as Record<string, unknown>;

    await pool.query(
      `UPDATE jobs SET status = 'completed',
       result = $1, completed_at = NOW() WHERE id = $2`,
      [JSON.stringify(result), jobId],
    );

    await publishEvent(jobId, "completed", "AI report generated & verified", {
      result,
    });

    logger.info(`ai_report job ${jobId} completed`);
    return result;
  } finally {
    clearTimeout(timeout);
  }
}
