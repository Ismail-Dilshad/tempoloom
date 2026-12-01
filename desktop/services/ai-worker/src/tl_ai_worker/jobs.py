"""Jobs and the queue the worker reads them from.

A job names a ``tl_ai`` method and its parameters, exactly like a local JSON-RPC request, so a job gives
the same result on the user's computer and on the server. Step 7 replaces ``MemoryQueue`` with the
online service's queue (chosen in an ADR); the worker code does not change.
"""

from __future__ import annotations

import json
from collections import deque
from dataclasses import dataclass, field
from typing import Any, Protocol

from tl_ai.rpc import handle


@dataclass(frozen=True)
class Job:
    id: str
    method: str
    params: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class Outcome:
    job_id: str
    ok: bool
    result: Any = None
    error: str | None = None


class Queue(Protocol):
    def take(self) -> Job | None: ...
    def finish(self, outcome: Outcome) -> None: ...


class MemoryQueue:
    """A queue in memory, for tests and running the worker alone."""

    def __init__(self, jobs: list[Job] | None = None) -> None:
        self.waiting: deque[Job] = deque(jobs or [])
        self.done: list[Outcome] = []

    def take(self) -> Job | None:
        return self.waiting.popleft() if self.waiting else None

    def finish(self, outcome: Outcome) -> None:
        self.done.append(outcome)


def run(job: Job) -> Outcome:
    """Runs one job through the same JSON-RPC handler the desktop helper uses."""
    reply = handle(json.dumps({"jsonrpc": "2.0", "id": job.id, "method": job.method, "params": job.params}))
    assert reply is not None  # a request with an id always gets a reply
    if "error" in reply:
        return Outcome(job.id, ok=False, error=reply["error"]["message"])
    return Outcome(job.id, ok=True, result=reply["result"])


def drain(queue: Queue) -> int:
    """Runs every waiting job; returns how many ran."""
    count = 0
    while (job := queue.take()) is not None:
        queue.finish(run(job))
        count += 1
    return count
