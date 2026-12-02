"""Videos from a pasted link, for the brain to learn from: what the link is (its title, creator, length,
size and licence) and a small copy of it (at most 720p) to study. Uses yt-dlp (the `link` extra). Only https
links; the copy is the app's to delete once it is studied.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from .rpc import method, notify

# Longer videos are refused: the brain studies at most their first 15 minutes, and a copy that long is slow.
MAX_SECONDS = 3 * 60 * 60
FORMAT = "bv*[height<=720]+ba/b[height<=720]/bv*+ba/b"


def check(url: str) -> str:
    url = (url or "").strip()
    parts = urlparse(url)
    if parts.scheme != "https" or not parts.netloc:
        raise ValueError("Paste a full https:// link to a video.")
    return url


def _ydl(extra: dict[str, Any] | None = None) -> Any:
    try:
        from yt_dlp import YoutubeDL
    except ImportError as e:
        raise RuntimeError("Links need the helper's link tools; reinstall the helper.") from e
    opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "noprogress": True,
        "logger": _Quiet(),
    }
    opts.update(extra or {})
    return YoutubeDL(opts)


class _Quiet:
    """yt-dlp's messages stay out of stdout (it carries the replies)."""

    def debug(self, msg: str) -> None:
        pass

    info = warning = debug

    def error(self, msg: str) -> None:
        pass


def summary(info: dict[str, Any], url: str) -> dict[str, Any]:
    """The facts the app shows about a link (from yt-dlp's info)."""
    size = info.get("filesize") or info.get("filesize_approx")
    if not size:
        for f in info.get("requested_formats") or []:
            size = (size or 0) + (f.get("filesize") or f.get("filesize_approx") or 0)
    thumbs = [t for t in info.get("thumbnails") or [] if str(t.get("url", "")).startswith("https://")]
    thumb = info.get("thumbnail") if str(info.get("thumbnail") or "").startswith("https://") else None
    if not thumb and thumbs:
        thumb = thumbs[-1]["url"]
    return {
        "url": url,
        "page": info.get("webpage_url") or url,
        "title": info.get("title") or "Untitled video",
        "creator": info.get("uploader") or info.get("channel") or info.get("creator"),
        "site": info.get("extractor_key") or info.get("extractor") or urlparse(url).netloc,
        "duration": info.get("duration"),
        "size": size or None,
        "thumbnail": thumb,
        "license": info.get("license"),
        "width": info.get("width"),
        "height": info.get("height"),
    }


def _one(info: dict[str, Any] | None) -> dict[str, Any]:
    if not info:
        raise RuntimeError("No video was found at that link.")
    if info.get("_type") == "playlist":
        entries = [e for e in info.get("entries") or [] if e]
        if not entries:
            raise RuntimeError("That link is a playlist with no videos.")
        info = entries[0]
    if info.get("is_live"):
        raise RuntimeError("That is a live stream; paste a link to a finished video.")
    return info


def _friendly(e: Exception) -> RuntimeError:
    text = str(e).replace("ERROR: ", "").strip()
    low = text.lower()
    if "private" in low or "sign in" in low or "login" in low:
        return RuntimeError("That video is private or needs a sign-in.")
    if "unsupported url" in low:
        return RuntimeError("No video was found at that link.")
    if "unable to download" in low or "network" in low or "getaddrinfo" in low:
        return RuntimeError("Could not reach that site. Check the link and your connection.")
    return RuntimeError(text.splitlines()[0] if text else "Could not read that link.")


@method("link.info")
def info(url: str) -> dict[str, Any]:
    """What a link is, without downloading it."""
    url = check(url)
    try:
        with _ydl({"format": FORMAT}) as ydl:
            data = _one(ydl.extract_info(url, download=False))
    except (ValueError, RuntimeError):
        raise
    except Exception as e:
        raise _friendly(e) from e
    return summary(data, url)


@method("link.download")
def download(url: str, dir: str, ffmpeg: str | None = None) -> dict[str, Any]:
    """A small copy of the link's video in `dir` (at most 720p, mp4), with progress notices."""
    url = check(url)
    out = Path(dir)
    out.mkdir(parents=True, exist_ok=True)

    def hook(d: dict[str, Any]) -> None:
        if d.get("status") != "downloading":
            return
        total = d.get("total_bytes") or d.get("total_bytes_estimate")
        got = d.get("downloaded_bytes") or 0
        if total:
            notify("progress", {"stage": "download", "percent": round(min(99.0, 100.0 * got / total), 1)})

    opts: dict[str, Any] = {
        "format": FORMAT,
        "merge_output_format": "mp4",
        "outtmpl": str(out / "%(id)s.%(ext)s"),
        "progress_hooks": [hook],
        "restrictfilenames": True,
        "overwrites": True,
        "match_filter": lambda i, *_: (
            "That video is too long to learn from (over 3 hours)."
            if (i.get("duration") or 0) > MAX_SECONDS
            else None
        ),
    }
    if ffmpeg:
        opts["ffmpeg_location"] = ffmpeg
    try:
        with _ydl(opts) as ydl:
            data = _one(ydl.extract_info(url, download=True))
            path = None
            for f in data.get("requested_downloads") or []:
                path = f.get("filepath") or path
            path = path or ydl.prepare_filename(data)
    except (ValueError, RuntimeError):
        raise
    except Exception as e:
        raise _friendly(e) from e
    if not path or not Path(path).is_file():
        raise RuntimeError("That video was not downloaded (it may be too long, or not a video).")
    notify("progress", {"stage": "download", "percent": 100})
    return {"path": str(path), **summary(data, url)}
