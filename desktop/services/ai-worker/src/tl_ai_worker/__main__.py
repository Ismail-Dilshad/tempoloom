"""``tl-ai-worker``: runs queued AI jobs. Without a configured queue it says so and exits."""

from __future__ import annotations

import os
import sys

from . import __version__


def main() -> int:
    queue_url = os.environ.get("TL_QUEUE_URL")
    if not queue_url:
        print(f"tl-ai-worker {__version__}: no queue set (TL_QUEUE_URL); nothing to do.", file=sys.stderr)
        return 0
    print(f"tl-ai-worker {__version__}: queues arrive in step 7 ({queue_url} not used yet).", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
