import json
import os
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import redis

_REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379")
_client: Optional[redis.Redis] = None


def _get_redis() -> Optional[redis.Redis]:
    global _client
    if _client is None:
        try:
            _client = redis.from_url(_REDIS_URL, decode_responses=True)
        except Exception:
            return None
    return _client


def publish_job_event(
    job_id: str,
    stage: str,
    message: str,
    extra: Optional[Dict[str, Any]] = None,
) -> None:
    """Publish a structured progress event to Redis Pub/Sub for SSE streaming."""
    client = _get_redis()
    if not client or not job_id:
        return

    payload: Dict[str, Any] = {
        "job_id": job_id,
        "stage": stage,
        "message": message,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    if extra:
        payload.update(extra)

    try:
        client.publish(f"job:{job_id}:events", json.dumps(payload))
    except Exception:
        # Never fail job execution if event publishing is unavailable
        pass
