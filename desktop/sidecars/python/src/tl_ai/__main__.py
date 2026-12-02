"""Entry point: `python -m tl_ai` (or `tl-ai`) serves JSON-RPC on stdin/stdout until stdin closes."""

from . import link, speech  # noqa: F401  (registers their methods)
from .rpc import serve


def main() -> None:
    serve()


if __name__ == "__main__":
    main()
