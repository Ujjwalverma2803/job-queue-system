import { Pool } from "pg";
import logger from "../utils/logger";
import fs from "fs";

const connectionString = process.env.DATABASE_URL || "";
const useSSL =
  connectionString.includes("sslmode=require") ||
  (process.env.NODE_ENV === "production" &&
    !connectionString.includes("sslmode=disable"));

logger.info(`Connecting to database...`);

export const pool = new Pool({
  connectionString,
  ssl: useSSL
    ? {
        rejectUnauthorized: false,
        checkServerIdentity: () => undefined,
      }
    : false,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on("connect", () => logger.info("PostgreSQL connected successfully"));
pool.on("error", (err) => {
  logger.error(`PostgreSQL pool error: ${err.message}`);
});

export default pool;
