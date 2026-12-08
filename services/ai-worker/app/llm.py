import json
import os
from typing import Any, Dict, List, Optional, Tuple


def _get_gemini_client():
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None
    from google import genai

    return genai.Client(api_key=api_key)


def generate_json(
    prompt: str,
    fallback: Dict[str, Any],
    model: Optional[str] = None,
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """
    Call Gemini for structured JSON output.
    Returns (parsed_json, usage_metadata).
    Falls back to deterministic demo output when GEMINI_API_KEY is not set.
    """
    model_name = model or os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
    client = _get_gemini_client()

    if client is None:
        return fallback, {
            "provider": "demo-fallback",
            "model": "deterministic-demo",
            "input_tokens": len(prompt.split()),
            "output_tokens": len(json.dumps(fallback).split()),
        }

    from google.genai import types

    response = client.models.generate_content(
        model=model_name,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            temperature=0.2,
        ),
    )

    text = (response.text or "").strip()
    parsed = json.loads(text)

    usage = getattr(response, "usage_metadata", None)
    usage_dict = {
        "provider": "gemini",
        "model": model_name,
        "input_tokens": getattr(usage, "prompt_token_count", 0) or 0,
        "output_tokens": getattr(usage, "candidates_token_count", 0) or 0,
    }
    return parsed, usage_dict
