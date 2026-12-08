import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import healthRouter from "./routes/health";
import jobsRouter from "./routes/jobs";
import { errorHandler } from "./middleware/errorHandler";

dotenv.config();

const app = express();

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json());

const uiDistPath = path.resolve(__dirname, "../../ui/dist");
const publicPath = path.resolve(__dirname, "../public");
const staticDir = fs.existsSync(path.join(publicPath, "index.html"))
  ? publicPath
  : fs.existsSync(path.join(uiDistPath, "index.html"))
    ? uiDistPath
    : null;

if (staticDir) {
  app.use(express.static(staticDir));
}

app.use("/", healthRouter);
app.use("/api", jobsRouter);

app.get("/", (_req, res) => {
  if (staticDir) {
    res.sendFile(path.join(staticDir, "index.html"));
    return;
  }
  res.json({
    service: "Distributed Job Queue",
    status: "running",
    endpoints: {
      health: "/health",
      jobs: "/api/jobs",
    },
  });
});

app.use(errorHandler);

export default app;
