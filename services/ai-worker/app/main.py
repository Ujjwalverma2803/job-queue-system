import os
from typing import Any, Dict

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from app.agent import run_research_agent

app = FastAPI(
    title="JobQueue AI Worker",
    description="LangGraph + Gemini AI Worker for Distributed Job Queue",
    version="1.0.0",
)


class ExecuteRequest(BaseModel):
    job_id: str = Field(..., min_length=1)
    payload: Dict[str, Any] = Field(default_factory=dict)


@app.get("/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "job-queue-ai-worker",
        "gemini_configured": bool(os.getenv("GEMINI_API_KEY", "").strip()),
        "langfuse_configured": bool(
            os.getenv("LANGFUSE_PUBLIC_KEY", "").strip()
            and os.getenv("LANGFUSE_SECRET_KEY", "").strip()
        ),
    }


@app.post("/execute")
def execute(req: ExecuteRequest) -> Dict[str, Any]:
    topic = req.payload.get("topic") or req.payload.get("query")
    if not topic or not isinstance(topic, str):
        raise HTTPException(status_code=400, detail="payload.topic is required")

    try:
        return run_research_agent(job_id=req.job_id, payload=req.payload)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
