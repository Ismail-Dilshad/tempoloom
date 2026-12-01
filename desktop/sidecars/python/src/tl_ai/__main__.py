"""Entry point: `python -m tl_ai` (or `tl-ai`) serves JSON-RPC on stdin/stdout until stdin closes."""

from .rpc import serve


def main() -> None:
    serve()


if __name__ == "__main__":
    main()
