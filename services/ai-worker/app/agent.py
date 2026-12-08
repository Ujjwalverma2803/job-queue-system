import os
import time
from typing import Any, Dict, List, Optional, TypedDict

from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, StateGraph

from app.events import publish_job_event
from app.llm import generate_json
from app.tools import fetch_url_summary, web_search


class AgentState(TypedDict):
    job_id: str
    topic: str
    report_format: str
    urls: List[str]
    plan_queries: List[str]
    tool_findings: List[Dict[str, Any]]
    draft_report: Dict[str, Any]
    verified: bool
    verification_notes: str
    retries: int
    max_retries: int
    total_input_tokens: int
    total_output_tokens: int
    provider: str
    model: str


def _get_langfuse():
    pub = os.getenv("LANGFUSE_PUBLIC_KEY", "").strip()
    sec = os.getenv("LANGFUSE_SECRET_KEY", "").strip()
    if not pub or not sec:
        return None
    try:
        from langfuse import Langfuse

        return Langfuse()
    except Exception:
        return None


def plan_node(state: AgentState) -> Dict[str, Any]:
    """Node 1: Break the topic into focused research sub-queries."""
    job_id = state["job_id"]
    topic = state["topic"]
    publish_job_event(
        job_id,
        "planning",
        f"Planning research sub-queries for: {topic}",
        {"node": "plan"},
    )

    prompt = (
        "You are a technical research planner. Given the topic below, return JSON with "
        'key "queries" containing 2 to 3 concise search queries.\n'
        f"Topic: {topic}"
    )
    fallback = {
        "queries": [
            f"{topic} architecture and core concepts",
            f"{topic} production best practices and trade-offs",
        ]
    }

    parsed, usage = generate_json(prompt, fallback)
    queries = parsed.get("queries") or fallback["queries"]
    if not isinstance(queries, list) or not queries:
        queries = fallback["queries"]

    return {
        "plan_queries": [str(q) for q in queries[:3]],
        "total_input_tokens": state["total_input_tokens"] + usage["input_tokens"],
        "total_output_tokens": state["total_output_tokens"] + usage["output_tokens"],
        "provider": usage["provider"],
        "model": usage["model"],
    }


def execute_node(state: AgentState) -> Dict[str, Any]:
    """Node 2: Run tools (web_search / fetch_url_summary) and synthesize structured report."""
    job_id = state["job_id"]
    topic = state["topic"]
    queries = state["plan_queries"]
    urls = state.get("urls", [])

    publish_job_event(
        job_id,
        "executing",
        f"Executing {len(queries)} search queries and synthesizing report",
        {"node": "execute", "queries": queries, "attempt": state["retries"] + 1},
    )

    findings: List[Dict[str, Any]] = []
    for q in queries:
        findings.extend(web_search(q, max_results=2))

    for url in urls[:2]:
        findings.append(fetch_url_summary(url))

    retry_hint = ""
    if state.get("verification_notes"):
        retry_hint = f"\nFix previous verification issue: {state['verification_notes']}"

    prompt = (
        "You are an AI research analyst. Using the findings below, produce a structured JSON report "
        'with keys: "title" (string), "executive_summary" (string), '
        '"key_findings" (list of 3-5 concise strings), "recommendations" (list of 2-3 strings), '
        'and "citations" (list of source URLs).\n'
        f"Topic: {topic}\n"
        f"Format: {state['report_format']}\n"
        f"Findings: {findings}"
        f"{retry_hint}"
    )

    citations = [f["url"] for f in findings if f.get("url")]
    fallback = {
        "title": f"AI Research Report: {topic}",
        "executive_summary": (
            f"Structured analysis of '{topic}' generated via the 3-stage LangGraph pipeline "
            "(Plan -> Execute -> Verify). Key architectural patterns, trade-offs, and practical "
            "recommendations are summarized below."
        ),
        "key_findings": [
            f"Core pattern: {findings[0]['snippet'][:140]}" if findings else f"Analyzed {topic}",
            f"Evaluated {len(queries)} planned sub-queries across {len(citations)} sources.",
            "Decoupled async execution allows retries, rate limiting, and dead-letter recovery.",
        ],
        "recommendations": [
            "Start with measurable SLAs (p95 latency, retry budget, and token cost per job).",
            "Validate structured LLM outputs before persisting or streaming to clients.",
        ],
        "citations": citations[:4],
    }

    draft, usage = generate_json(prompt, fallback)
    return {
        "tool_findings": findings,
        "draft_report": draft,
        "total_input_tokens": state["total_input_tokens"] + usage["input_tokens"],
        "total_output_tokens": state["total_output_tokens"] + usage["output_tokens"],
        "provider": usage["provider"],
        "model": usage["model"],
    }


def verify_node(state: AgentState) -> Dict[str, Any]:
    """Node 3: Verify required report fields and quality; trigger retry if incomplete."""
    job_id = state["job_id"]
    draft = state.get("draft_report", {})

    publish_job_event(
        job_id,
        "verifying",
        "Verifying structured report schema and completeness",
        {"node": "verify"},
    )

    required_keys = ["title", "executive_summary", "key_findings", "recommendations"]
    missing = [k for k in required_keys if not draft.get(k)]
    findings_ok = isinstance(draft.get("key_findings"), list) and len(draft["key_findings"]) >= 2

    if not missing and findings_ok:
        return {
            "verified": True,
            "verification_notes": "Passed schema and completeness checks.",
        }

    notes = f"Missing or incomplete fields: {missing or 'key_findings too short'}"
    next_retries = state["retries"] + 1
    if next_retries <= state["max_retries"]:
        publish_job_event(
            job_id,
            "retrying",
            f"Verification failed ({notes}); retrying execution",
            {"node": "verify", "retry": next_retries},
        )
    return {
        "verified": False,
        "verification_notes": notes,
        "retries": next_retries,
    }


def should_retry(state: AgentState) -> str:
    if state.get("verified"):
        return END
    if state.get("retries", 0) <= state.get("max_retries", 2):
        return "execute"
    return END


def build_graph(checkpointer: Any):
    workflow = StateGraph(AgentState)
    workflow.add_node("plan", plan_node)
    workflow.add_node("execute", execute_node)
    workflow.add_node("verify", verify_node)

    workflow.set_entry_point("plan")
    workflow.add_edge("plan", "execute")
    workflow.add_edge("execute", "verify")
    workflow.add_conditional_edges(
        "verify",
        should_retry,
        {
            "execute": "execute",
            END: END,
        },
    )
    return workflow.compile(checkpointer=checkpointer)


def run_research_agent(
    job_id: str,
    payload: Dict[str, Any],
    use_postgres_checkpointer: bool = True,
) -> Dict[str, Any]:
    """Execute the LangGraph agent with Postgres checkpointing and optional Langfuse trace."""
    start_time = time.perf_counter()
    topic = str(payload.get("topic") or payload.get("query") or "").strip()
    report_format = str(payload.get("format") or "executive_summary")
    urls = payload.get("urls") if isinstance(payload.get("urls"), list) else []

    initial_state: AgentState = {
        "job_id": job_id,
        "topic": topic,
        "report_format": report_format,
        "urls": [str(u) for u in urls],
        "plan_queries": [],
        "tool_findings": [],
        "draft_report": {},
        "verified": False,
        "verification_notes": "",
        "retries": 0,
        "max_retries": 2,
        "total_input_tokens": 0,
        "total_output_tokens": 0,
        "provider": "unknown",
        "model": "unknown",
    }

    config = {"configurable": {"thread_id": f"job-{job_id}"}}
    db_url = os.getenv("DATABASE_URL", "").strip()

    langfuse = _get_langfuse()
    trace = None
    if langfuse:
        try:
            trace = langfuse.trace(
                name="ai_report_agent",
                id=job_id,
                input={"topic": topic, "format": report_format},
            )
        except Exception:
            trace = None

    final_state: Dict[str, Any]
    checkpointer_type = "memory"

    if use_postgres_checkpointer and db_url:
        try:
            from langgraph.checkpoint.postgres import PostgresSaver

            with PostgresSaver.from_conn_string(db_url) as checkpointer:
                checkpointer.setup()
                graph = build_graph(checkpointer)
                final_state = graph.invoke(initial_state, config=config)
                checkpointer_type = "postgres"
        except Exception:
            graph = build_graph(MemorySaver())
            final_state = graph.invoke(initial_state, config=config)
    else:
        graph = build_graph(MemorySaver())
        final_state = graph.invoke(initial_state, config=config)

    latency_ms = round((time.perf_counter() - start_time) * 1000, 2)

    result = {
        "job_id": job_id,
        "topic": topic,
        "report": final_state["draft_report"],
        "plan_queries": final_state["plan_queries"],
        "verified": final_state["verified"],
        "verification_notes": final_state["verification_notes"],
        "retries": final_state["retries"],
        "metadata": {
            "provider": final_state["provider"],
            "model": final_state["model"],
            "checkpointer": checkpointer_type,
            "thread_id": f"job-{job_id}",
            "latency_ms": latency_ms,
            "input_tokens": final_state["total_input_tokens"],
            "output_tokens": final_state["total_output_tokens"],
            "sources_checked": len(final_state["tool_findings"]),
        },
    }

    if trace:
        try:
            trace.update(output=result["report"], metadata=result["metadata"])
            langfuse.flush()
        except Exception:
            pass

    return result
