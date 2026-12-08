"""
Lightweight automated eval suite for the LangGraph AI Research Agent.
Run with: pytest evals/test_agent.py -v
"""
from app.agent import run_research_agent, verify_node


GOLDEN_TOPICS = [
    "Redis Streams vs BullMQ for distributed job queues",
    "PostgreSQL FOR UPDATE locking for payment ledgers",
    "Server-Sent Events vs WebSockets for LLM streaming",
    "LangGraph checkpointing for fault-tolerant AI agents",
    "Rate limiting strategies with Redis sliding windows",
]


def test_agent_produces_verified_structured_report():
    for idx, topic in enumerate(GOLDEN_TOPICS):
        result = run_research_agent(
            job_id=f"eval-{idx}",
            payload={"topic": topic, "format": "executive_summary"},
            use_postgres_checkpointer=False,
        )
        assert result["verified"] is True
        report = result["report"]
        assert isinstance(report.get("title"), str) and len(report["title"]) > 5
        assert isinstance(report.get("executive_summary"), str) and len(report["executive_summary"]) > 20
        assert isinstance(report.get("key_findings"), list) and len(report["key_findings"]) >= 2
        assert isinstance(report.get("recommendations"), list) and len(report["recommendations"]) >= 1
        assert len(result["plan_queries"]) >= 2
        assert result["metadata"]["latency_ms"] >= 0


def test_verifier_triggers_retry_on_incomplete_draft():
    incomplete_state = {
        "job_id": "eval-retry",
        "topic": "Test topic",
        "report_format": "executive_summary",
        "urls": [],
        "plan_queries": ["q1", "q2"],
        "tool_findings": [],
        "draft_report": {"title": "Only title"},
        "verified": False,
        "verification_notes": "",
        "retries": 0,
        "max_retries": 2,
        "total_input_tokens": 0,
        "total_output_tokens": 0,
        "provider": "demo-fallback",
        "model": "deterministic-demo",
    }
    outcome = verify_node(incomplete_state)
    assert outcome["verified"] is False
    assert outcome["retries"] == 1
