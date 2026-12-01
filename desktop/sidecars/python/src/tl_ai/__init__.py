"""Tempoloom Desktop's Python helper.

The Rust engine starts it as a child process and talks JSON-RPC 2.0 over stdin/stdout, one JSON object per
line. Each capability (speech to text, scene and beat detection, faces, local models) is one method.
"""

__version__ = "0.1.0"
