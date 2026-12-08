import { Pool } from "pg";

const connectionString = process.env.DATABASE_URL || "";
const useSSL =
  connectionString.includes("sslmode=require") ||
  (process.env.NODE_ENV === "production" &&
    !connectionString.includes("sslmode=disable"));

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

export default pool;
