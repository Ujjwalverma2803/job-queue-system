import { useEffect, useRef, useState } from "react";

type JobType = "ai_report" | "report" | "image" | "email";
type Priority = "high" | "medium" | "low";

interface JobRecord {
  id: string;
  type: JobType;
  priority: Priority;
  status: string;
  payload: Record<string, unknown>;
  result?: Record<string, any> | null;
  error?: string | null;
  attempts: number;
  max_attempts: number;
  created_at: string;
}

interface StreamEvent {
  stage: string;
  message: string;
  timestamp?: string;
  result?: Record<string, any>;
  error?: string;
}

interface HealthResponse {
  status: string;
  dependencies?: {
    postgres?: string;
    redis?: string;
    ai_worker?: string;
  };
}

const API_BASE = import.meta.env.VITE_API_URL || "";

const TOPIC_PRESETS = [
  "Redis Streams vs BullMQ for distributed AI queues",
  "PostgreSQL FOR UPDATE locking for payment ledgers",
  "Server-Sent Events vs WebSockets for LLM streaming",
  "LangGraph checkpointing for fault-tolerant agents",
];

const PIPELINE_STAGES = [
  { key: "pending", label: "Queued" },
  { key: "planning", label: "Plan" },
  { key: "executing", label: "Execute" },
  { key: "verifying", label: "Verify" },
  { key: "completed", label: "Done" },
];

export default function App() {
  const [apiKey, setApiKey] = useState("premium-api-key-456");
  const [jobType, setJobType] = useState<JobType>("ai_report");
  const [priority, setPriority] = useState<Priority>("high");
  const [topic, setTopic] = useState(TOPIC_PRESETS[0]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [stats, setStats] = useState<Record<string, string>>({});
  const [jobs, setJobs] = useState<JobRecord[]>([]);

  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [events, setEvents] = useState<StreamEvent[]>([]);
  const [currentStage, setCurrentStage] = useState<string>("idle");
  const [activeResult, setActiveResult] = useState<Record<string, any> | null>(
    null,
  );

  const eventSourceRef = useRef<EventSource | null>(null);

  const fetchDashboardData = async () => {
    try {
      const [hRes, sRes, jRes] = await Promise.all([
        fetch(`${API_BASE}/health`),
        fetch(`${API_BASE}/api/stats`, { headers: { "x-api-key": apiKey } }),
        fetch(`${API_BASE}/api/jobs?limit=12`, {
          headers: { "x-api-key": apiKey },
        }),
      ]);
      if (hRes.ok || hRes.status === 503) setHealth(await hRes.json());
      if (sRes.ok) {
        const sData = await sRes.json();
        setStats(sData.totals || {});
      }
      if (jRes.ok) {
        const jData = await jRes.json();
        setJobs(jData.jobs || []);
      }
    } catch {
      // Ignore transient polling errors
    }
  };

  useEffect(() => {
    void fetchDashboardData();
    const timer = setInterval(() => void fetchDashboardData(), 4000);
    return () => clearInterval(timer);
  }, [apiKey]);

  useEffect(() => {
    return () => {
      eventSourceRef.current?.close();
    };
  }, []);

  const startStream = (jobId: string) => {
    eventSourceRef.current?.close();
    setActiveJobId(jobId);
    setEvents([]);
    setActiveResult(null);
    setCurrentStage("pending");

    const url = `${API_BASE}/api/jobs/${jobId}/stream?api_key=${encodeURIComponent(apiKey)}`;
    const es = new EventSource(url);
    eventSourceRef.current = es;

    es.onmessage = (msg) => {
      try {
        const data: StreamEvent = JSON.parse(msg.data);
        setEvents((prev) => [...prev, data]);
        if (data.stage) {
          setCurrentStage(data.stage);
        }
        if (data.result) {
          setActiveResult(data.result);
        }
        if (data.stage === "completed" || data.stage === "failed") {
          es.close();
          void fetchDashboardData();
        }
      } catch {
        // ignore malformed event
      }
    };

    es.onerror = () => {
      es.close();
    };
  };

  const buildPayload = (): Record<string, unknown> => {
    if (jobType === "ai_report") {
      return { topic, format: "executive_summary" };
    }
    if (jobType === "report") {
      return { report_type: "daily_summary", date_range: "last_7_days" };
    }
    if (jobType === "image") {
      return { image_url: "https://example.com/sample.png", width: 800 };
    }
    return {
      to: "candidate@example.com",
      subject: "JobQueue Notification",
      body: "Processed by Distributed Job Queue",
    };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);

    try {
      const res = await fetch(`${API_BASE}/api/jobs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
        },
        body: JSON.stringify({
          type: jobType,
          priority,
          payload: buildPayload(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to submit job");
        return;
      }
      startStream(data.job_id);
      void fetchDashboardData();
    } catch (err: any) {
      setErrorMsg(err?.message || "Network error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetry = async (jobId: string) => {
    setErrorMsg(null);
    const res = await fetch(`${API_BASE}/api/jobs/${jobId}/retry`, {
      method: "POST",
      headers: { "x-api-key": apiKey },
    });
    if (res.ok) {
      startStream(jobId);
      void fetchDashboardData();
    }
  };

  const stageIndex = PIPELINE_STAGES.findIndex((s) => s.key === currentStage);

  const renderStepClass = (idx: number, key: string) => {
    if (currentStage === "failed" && idx === Math.max(stageIndex, 0)) {
      return "step failed";
    }
    if (currentStage === "completed") return "step done";
    if (key === currentStage || (currentStage === "dispatching" && key === "pending")) {
      return "step active";
    }
    if (stageIndex > idx) return "step done";
    return "step";
  };

  return (
    <div className="container">
      <header className="header">
        <div className="brand">
          <h1>JobQueue AI — Polyglot Control Plane</h1>
          <p>
            Node.js + Bull + Redis Rate Limiter → Python FastAPI + LangGraph
            Agent + PostgreSQL Checkpointer
          </p>
        </div>
        <div className="health-bar">
          <span className="badge">
            <span
              className={`dot ${health?.status === "ok" ? "ok" : "err"}`}
            />
            API
          </span>
          <span className="badge">
            <span
              className={`dot ${health?.dependencies?.postgres === "connected" ? "ok" : "err"}`}
            />
            Postgres
          </span>
          <span className="badge">
            <span
              className={`dot ${health?.dependencies?.redis === "connected" ? "ok" : "err"}`}
            />
            Redis
          </span>
          <span className="badge">
            <span
              className={`dot ${health?.dependencies?.ai_worker === "connected" ? "ok" : "warn"}`}
            />
            AI Worker
          </span>
          {window.location.hostname === "localhost" && (
            <a
              href="http://localhost:3001"
              target="_blank"
              rel="noreferrer"
              className="btn-sm"
              style={{ textDecoration: "none" }}
            >
              BullBoard UI ↗
            </a>
          )}
        </div>
      </header>

      <section className="stats-grid">
        <div className="stat-card">
          <div className="stat-label">Total Jobs</div>
          <div className="stat-value">{stats.total ?? "0"}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Pending</div>
          <div className="stat-value" style={{ color: "#fcd34d" }}>
            {stats.pending ?? "0"}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Active</div>
          <div className="stat-value" style={{ color: "#67e8f9" }}>
            {stats.active ?? "0"}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Completed</div>
          <div className="stat-value" style={{ color: "#86efac" }}>
            {stats.completed ?? "0"}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Dead Letter (Failed)</div>
          <div className="stat-value" style={{ color: "#fca5a5" }}>
            {stats.failed ?? "0"}
          </div>
        </div>
      </section>

      <section className="main-grid">
        <div className="card">
          <h2>Submit Distributed Job</h2>
          {errorMsg && <div className="error-banner">{errorMsg}</div>}
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label>API Key Tier (Tests RBAC & Rate Limiting)</label>
              <select
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              >
                <option value="premium-api-key-456">
                  Premium Tier (high priority allowed, 100 req/min)
                </option>
                <option value="free-api-key-123">
                  Free Tier (high priority returns 403, 10 req/min)
                </option>
              </select>
            </div>

            <div className="row-2">
              <div className="form-group">
                <label>Job Type</label>
                <select
                  value={jobType}
                  onChange={(e) => setJobType(e.target.value as JobType)}
                >
                  <option value="ai_report">ai_report (LangGraph + Gemini)</option>
                  <option value="report">report (Node Worker)</option>
                  <option value="image">image (Node Worker)</option>
                  <option value="email">email (Node Worker)</option>
                </select>
              </div>
              <div className="form-group">
                <label>Priority Tier</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as Priority)}
                >
                  <option value="high">High (1)</option>
                  <option value="medium">Medium (5)</option>
                  <option value="low">Low (10)</option>
                </select>
              </div>
            </div>

            {jobType === "ai_report" && (
              <div className="form-group">
                <label>AI Research Topic</label>
                <textarea
                  rows={3}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Enter a technical or business topic to research..."
                  required
                />
                <div className="presets">
                  {TOPIC_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      className="preset-btn"
                      onClick={() => setTopic(p)}
                    >
                      {p.slice(0, 32)}...
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button
              type="submit"
              className="btn-primary"
              disabled={submitting}
            >
              {submitting ? "Enqueuing..." : "Enqueue Job & Stream Live SSE"}
            </button>
          </form>
        </div>

        <div className="card">
          <h2>
            Live Agent Pipeline (SSE){" "}
            {activeJobId && (
              <span style={{ color: "var(--muted)", fontSize: "0.8rem" }}>
                #{activeJobId.slice(0, 8)}
              </span>
            )}
          </h2>

          <div className="stepper">
            {PIPELINE_STAGES.map((s, idx) => (
              <div key={s.key} className={renderStepClass(idx, s.key)}>
                {s.label}
              </div>
            ))}
          </div>

          <div className="event-log">
            {events.length === 0 ? (
              <div style={{ color: "var(--muted)" }}>
                Submit an ai_report job or click "Stream" on any row below to
                watch real-time LangGraph node transitions.
              </div>
            ) : (
              events.map((ev, i) => (
                <div key={i} className="event-item">
                  <span style={{ color: "var(--cyan)" }}>[{ev.stage}]</span>{" "}
                  <span>{ev.message}</span>
                </div>
              ))
            )}
          </div>

          {activeResult?.report && (
            <div className="report-box">
              <h3>{activeResult.report.title}</h3>
              <p style={{ margin: "0 0 10px", fontSize: "0.88rem" }}>
                {activeResult.report.executive_summary}
              </p>
              {Array.isArray(activeResult.report.key_findings) && (
                <ul style={{ margin: "0 0 8px", paddingLeft: "18px", fontSize: "0.84rem" }}>
                  {activeResult.report.key_findings.map(
                    (item: string, idx: number) => (
                      <li key={idx}>{item}</li>
                    ),
                  )}
                </ul>
              )}
              {activeResult.metadata && (
                <div className="meta-pills">
                  <span className="meta-pill">
                    Model: {activeResult.metadata.model}
                  </span>
                  <span className="meta-pill">
                    Checkpointer: {activeResult.metadata.checkpointer}
                  </span>
                  <span className="meta-pill">
                    Latency: {activeResult.metadata.latency_ms}ms
                  </span>
                  <span className="meta-pill">
                    Tokens: {activeResult.metadata.input_tokens} in /{" "}
                    {activeResult.metadata.output_tokens} out
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="card">
        <h2>Recent Jobs & Dead-Letter Queue</h2>
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Job ID</th>
                <th>Type</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {jobs.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ color: "var(--muted)" }}>
                    No jobs yet. Submit one above!
                  </td>
                </tr>
              ) : (
                jobs.map((job) => (
                  <tr key={job.id}>
                    <td style={{ fontFamily: "monospace" }}>
                      {job.id.slice(0, 8)}...
                    </td>
                    <td>{job.type}</td>
                    <td>{job.priority}</td>
                    <td>
                      <span className={`status-pill status-${job.status}`}>
                        {job.status}
                      </span>
                    </td>
                    <td>
                      {job.attempts}/{job.max_attempts}
                    </td>
                    <td style={{ display: "flex", gap: "6px" }}>
                      <button
                        type="button"
                        className="btn-sm"
                        onClick={() => startStream(job.id)}
                      >
                        Inspect / Stream
                      </button>
                      {(job.status === "failed" ||
                        job.status === "cancelled") && (
                        <button
                          type="button"
                          className="btn-sm"
                          onClick={() => void handleRetry(job.id)}
                        >
                          Retry DLQ
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
