#!/usr/bin/env python3
"""Keep API keys and raw error text out of anything this repo publishes.

On Sept 25, 2026 a CollegeFootballData key pasted with a stray line break made
Python raise "Invalid header value b'Bearer <the key>'", and that message was
written into the public JSON as the reason the page was stale. Two guards:

  clean(text)   -> text with every key-like string replaced by [hidden]
  why(exc)      -> a short, page-safe reason for an exception (never its text)

  git diff --cached -U0 | python3 scripts/ci/redact.py --scan
                -> exit 3 if a line being committed carries something key-like.
                   commit_push.sh runs this before every automatic commit.
"""
import os, re, sys

SECRET_ENV = ("CFBD_API_KEY", "ODDS_API_KEY", "OPEN_METEO_API_KEY", "GH_TOKEN", "GITHUB_TOKEN")
PATTERNS = [
    r"Bearer\s+[A-Za-z0-9+/=_\-.]{16,}",
    r"(?i:api_?key)\s*[=:]\s*[\"']?[A-Za-z0-9+/=_\-]{16,}",
    r"gh[pousr]_[A-Za-z0-9]{20,}",
    r"github_pat_[A-Za-z0-9_]{20,}",
    r"(?:sk|rk)_live_[A-Za-z0-9]{10,}",
    r"-----BEGIN [A-Z ]*PRIVATE KEY",
]
RX = re.compile("|".join(f"(?:{p})" for p in PATTERNS))


def _literals():
    out = set()
    for name in SECRET_ENV:
        raw = os.environ.get(name) or ""
        for v in (raw, raw.strip(), "".join(raw.split())):
            if len(v) >= 12:
                out.add(v)
    return sorted(out, key=len, reverse=True)


def clean(text):
    s = str(text)
    for v in _literals():
        s = s.replace(v, "[hidden]")
    return RX.sub("[hidden]", s)


def why(e):
    """'HTTP 503', 'timed out', 'network error' or the exception's type name."""
    code = getattr(e, "code", None)
    if isinstance(code, int):
        return f"HTTP {code}"
    name = type(e).__name__
    text = f"{name} {getattr(e, 'reason', '')}".lower()
    if "timeout" in text or "timed out" in text:
        return "timed out"
    if name in ("URLError", "ConnectionError", "ConnectionResetError", "RemoteDisconnected", "IncompleteRead"):
        return "network error"
    return name


def scan(stream):
    """Names of the files whose added lines carry something key-like."""
    bad, path, lits = [], "?", _literals()
    for line in stream:
        if line.startswith("+++ "):
            path = line[4:].strip()
            path = path[2:] if path.startswith("b/") else path
        elif line.startswith("+") and (RX.search(line) or any(v in line for v in lits)):
            if path not in bad and path != "scripts/ci/redact.py":
                bad.append(path)
    return bad


if __name__ == "__main__":
    if sys.argv[1:] != ["--scan"]:
        sys.exit("usage: git diff --cached -U0 | redact.py --scan")
    sys.stdin.reconfigure(errors="replace")
    hits = scan(sys.stdin)
    if hits:
        print("::error title=Commit blocked: a key would have been published::"
              + ", ".join(hits) + " — nothing was committed")
        sys.exit(3)
