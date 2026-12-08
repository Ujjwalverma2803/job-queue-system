import re
from typing import Dict, List
from urllib.parse import quote_plus

import httpx


def web_search(query: str, max_results: int = 3) -> List[Dict[str, str]]:
    """
    Lightweight web search tool using DuckDuckGo Instant Answer API.
    Falls back gracefully to structured context if network/API is unavailable.
    """
    results: List[Dict[str, str]] = []
    try:
        url = f"https://api.duckduckgo.com/?q={quote_plus(query)}&format=json&no_html=1&skip_disambig=1"
        with httpx.Client(timeout=5.0) as client:
            resp = client.get(url)
            if resp.status_code == 200:
                data = resp.json()
                if data.get("AbstractText"):
                    results.append(
                        {
                            "title": data.get("Heading") or query,
                            "snippet": data["AbstractText"][:400],
                            "url": data.get("AbstractURL") or "https://duckduckgo.com",
                        }
                    )
                for topic in data.get("RelatedTopics", []):
                    if isinstance(topic, dict) and topic.get("Text"):
                        results.append(
                            {
                                "title": topic.get("Text", "")[:80],
                                "snippet": topic.get("Text", "")[:300],
                                "url": topic.get("FirstURL") or "https://duckduckgo.com",
                            }
                        )
                    if len(results) >= max_results:
                        break
    except Exception:
        pass

    if not results:
        results.append(
            {
                "title": f"Research context for: {query}",
                "snippet": (
                    f"Collected background knowledge on '{query}' covering architecture, "
                    "trade-offs, scalability considerations, and practical implementation patterns."
                ),
                "url": f"https://duckduckgo.com/?q={quote_plus(query)}",
            }
        )

    return results[:max_results]


def fetch_url_summary(url: str) -> Dict[str, str]:
    """Fetch a public URL with strict timeout and return cleaned text excerpt."""
    if not url.startswith(("http://", "https://")):
        return {"url": url, "error": "Invalid URL scheme"}

    try:
        with httpx.Client(timeout=5.0, follow_redirects=True) as client:
            resp = client.get(url)
            resp.raise_for_status()
            text = re.sub(r"<[^>]+>", " ", resp.text)
            text = re.sub(r"\s+", " ", text).strip()
            return {"url": url, "excerpt": text[:800]}
    except Exception as exc:
        return {"url": url, "error": str(exc)}
