"""JSON-RPC 2.0 over lines: read a request, call its method, write the reply.

Methods are registered with @method. Errors follow the JSON-RPC codes, so the Rust side can tell a bad
request from a failed job. Nothing here prints to stdout except replies (logs go to stderr).
"""

from __future__ import annotations

import json
import sys
from collections.abc import Callable
from typing import IO, Any

from . import __version__

PARSE_ERROR = -32700
INVALID_REQUEST = -32600
METHOD_NOT_FOUND = -32601
INVALID_PARAMS = -32602
INTERNAL_ERROR = -32603

Handler = Callable[..., Any]
METHODS: dict[str, Handler] = {}


def method(name: str) -> Callable[[Handler], Handler]:
    def register(fn: Handler) -> Handler:
        METHODS[name] = fn
        return fn

    return register


@method("ping")
def ping() -> str:
    return "pong"


@method("capabilities")
def capabilities() -> dict[str, Any]:
    """What this helper can do, so the app shows only what is installed."""
    return {"version": __version__, "methods": sorted(METHODS)}


_out: IO[str] | None = None


def notify(name: str, params: dict[str, Any]) -> None:
    """A notice while a method runs (its progress): a JSON-RPC notification, which has no id."""
    if _out is not None:
        _out.write(
            json.dumps({"jsonrpc": "2.0", "method": name, "params": params}, ensure_ascii=False) + "\n"
        )
        _out.flush()


def _error(id_: Any, code: int, message: str) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": id_, "error": {"code": code, "message": message}}


def handle(line: str) -> dict[str, Any] | None:
    """One request line in, one reply out (None for notifications, which have no id)."""
    try:
        req = json.loads(line)
    except json.JSONDecodeError as e:
        return _error(None, PARSE_ERROR, f"Not JSON: {e.msg}")
    if not isinstance(req, dict) or req.get("jsonrpc") != "2.0" or not isinstance(req.get("method"), str):
        id_ = req.get("id") if isinstance(req, dict) else None
        return _error(id_, INVALID_REQUEST, "Not a JSON-RPC 2.0 request")
    id_, params = req.get("id"), req.get("params", {})
    fn = METHODS.get(req["method"])
    if fn is None:
        return _error(id_, METHOD_NOT_FOUND, f"No method {req['method']}")
    try:
        result = fn(*params) if isinstance(params, list) else fn(**params)
    except TypeError as e:
        return _error(id_, INVALID_PARAMS, str(e))
    except Exception as e:  # a failed job, reported rather than crashing the helper
        return _error(id_, INTERNAL_ERROR, str(e))
    if "id" not in req:
        return None
    return {"jsonrpc": "2.0", "id": id_, "result": result}


def serve(stdin: IO[str] = sys.stdin, stdout: IO[str] = sys.stdout) -> None:
    global _out
    _out = stdout
    for line in stdin:
        if not line.strip():
            continue
        reply = handle(line)
        if reply is not None:
            stdout.write(json.dumps(reply, ensure_ascii=False) + "\n")
            stdout.flush()
