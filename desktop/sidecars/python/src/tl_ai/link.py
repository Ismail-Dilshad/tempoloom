"""Videos from a pasted link, for the brain to learn from: what the link is (its title, creator, length,
size and licence) and a small copy of it (about 720p) to study. Uses yt-dlp with its extras (the `link`
extra): YouTube, TikTok, Instagram, Facebook, Dailymotion, Twitch and the many other sites it knows, and
direct links to video files or streams. What is pasted is read kindly: share text around a link, a link
without https:// and http:// links all work. Protected (DRM) videos can't be fetched. Private ones, and
sites that ask for a sign-in for every video (Vimeo, Reddit), need one: when the user turns it on, the
sign-in from the browser they choose is used (`browser`; read on this computer for this fetch, never kept).
The copy is the app's to delete once it is studied.
"""

from __future__ import annotations

import ipaddress
import re
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from .rpc import method, notify

# Longer videos are refused: the brain studies at most their first 15 minutes, and a copy that long is slow.
MAX_SECONDS = 3 * 60 * 60
# Any video, with sound where it has it; sites that keep picture and sound apart are merged by FFmpeg.
FORMAT = "bv*+ba/b/bv*"
# The copy nearest 720p (on its short side, so tall phone videos count the same), mp4 when there is a choice.
SORT = ["res:720", "ext:mp4:m4a"]
# Seconds without an answer before a site counts as not answering.
TIMEOUT = 25

ASK = "Paste a link to a video, like https://www.tiktok.com/@name/video/123."
# a web address in pasted text: with its scheme, starting www., or a name with a dot and a path
_LINK = re.compile(
    r"(?i)((?:https?://|www\.)[^\s<>\"']+|(?<![@\w.])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/[^\s<>\"']*)"
)


def check(url: str) -> str:
    """The link in what was pasted, as a full web address (https:// added when it has none)."""
    found = _LINK.search((url or "").strip())
    if not found:
        raise ValueError(ASK)
    link = found.group(1).rstrip(".,;:!?)]}")
    if not re.match(r"(?i)https?://", link):
        link = "https://" + link
    host = (urlparse(link).hostname or "").lower()
    if "." not in host:
        raise ValueError(ASK)
    try:
        ipaddress.ip_address(host)
        is_ip = True
    except ValueError:
        is_ip = False
    if is_ip or host == "localhost" or host.endswith((".local", ".localhost", ".internal")):
        raise ValueError("Paste a link to a video on the web.")
    return link


# Browsers whose sign-in can be used for videos that need one (only when the user turns it on). yt-dlp reads
# the browser's cookies on this computer and sends each only to its own site; nothing is kept.
BROWSERS = {
    "firefox": "Firefox",
    "chrome": "Chrome",
    "edge": "Edge",
    "brave": "Brave",
    "opera": "Opera",
    "vivaldi": "Vivaldi",
    "chromium": "Chromium",
}
# On Windows these keep their sign-ins locked while open, and newer versions encrypt them for themselves only
_LOCKED = ("chrome", "edge", "brave", "opera", "vivaldi", "chromium")


def browser_of(browser: str | None) -> str | None:
    """The browser to sign in with, if one was chosen (and is one we know)."""
    if not browser:
        return None
    browser = browser.strip().lower()
    if browser not in BROWSERS:
        raise ValueError(f"Signing in with {browser} isn't supported. Choose Firefox, Chrome, Edge or Brave.")
    return browser


def _ydl(extra: dict[str, Any] | None = None, browser: str | None = None) -> Any:
    try:
        from yt_dlp import YoutubeDL
    except ImportError as e:
        raise RuntimeError("Links need the helper's link tools; reinstall the helper.") from e
    opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        # a profile, a post with several videos or a playlist: only its first video is used
        "playlist_items": "1",
        "noprogress": True,
        "socket_timeout": TIMEOUT,
        "retries": 3,
        "fragment_retries": 3,
        "format": FORMAT,
        "format_sort": SORT,
        "logger": _Quiet(),
    }
    if browser:
        opts["cookiesfrombrowser"] = (browser,)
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
    title = (info.get("title") or "").strip()
    # some sites (Instagram, Facebook) give no title, or one that is just the post's text; keep it short
    if not title or title.lower().startswith("video by"):
        title = (info.get("description") or "").strip().splitlines()[0] if info.get("description") else title
    # Facebook's "119 reactions · 1.4K shares | the post | by Name"
    title = re.sub(
        r"(?i)^(?:[\d.,]+\s*[KMB]?\s+(?:views?|reactions?|shares?|comments?)\s*[·•|,]?\s*)+\|\s*", "", title
    )
    if len(title) > 90:
        title = title[:87].rstrip() + "…"
    site = info.get("extractor_key") or info.get("extractor") or urlparse(url).netloc
    return {
        "url": url,
        "page": info.get("webpage_url") or url,
        "title": title or "Untitled video",
        "creator": info.get("uploader") or info.get("channel") or info.get("creator"),
        "site": "Web video" if site == "Generic" else site,
        "duration": info.get("duration"),
        "size": size or None,
        "thumbnail": thumb,
        "license": info.get("license"),
        "width": info.get("width"),
        "height": info.get("height"),
    }


def _one(info: dict[str, Any] | None) -> dict[str, Any]:
    if not info:
        raise RuntimeError("No video was found at that link. Check it opens a video in your browser.")
    if info.get("_type") in ("playlist", "multi_video"):
        entries = [e for e in info.get("entries") or [] if e]
        if not entries:
            raise RuntimeError("No video was found at that link. Check it opens a video in your browser.")
        info = entries[0]
    if info.get("is_live"):
        raise RuntimeError("That is a live stream; paste a link to a finished video.")
    return info


SIGN_IN = (
    "That video is private or needs a sign-in. Turn on Use my browser's sign-in, "
    "or download it yourself and use Video file."
)


def signed_in_still(browser: str) -> str:
    """A video that still needs a sign-in although one was used."""
    name = BROWSERS[browser]
    text = f"That video still needs a sign-in. Sign in to the site in {name}, then try again."
    if browser in _LOCKED:
        text += f" If you are signed in, {name} may be protecting its sign-ins; Firefox works best."
    return text


def _cookie_trouble(e: Exception, browser: str) -> RuntimeError:
    """Why the browser's sign-in couldn't be read."""
    name = BROWSERS[browser]
    cause = e.__context__ or e
    low = f"{type(cause).__name__} {cause}".lower()
    if "could not find" in low or "filenotfound" in low:
        return RuntimeError(
            f"{name} doesn't seem to be set up on this computer. Choose the browser you sign in with."
        )
    if "copy" in low or "permission" in low or "locked" in low or "being used" in low:
        return RuntimeError(f"Close {name} and try again: it keeps its sign-ins locked while it's open.")
    return RuntimeError(
        f"Couldn't read your sign-in from {name}. Try Firefox, or download the video yourself."
    )


def _friendly(e: Exception, browser: str | None = None) -> RuntimeError:
    """What went wrong, in plain words (yt-dlp's own text names its options and its bug tracker)."""
    if browser and type(e).__name__ == "CookieLoadError":
        return _cookie_trouble(e, browser)
    text = str(e).replace("ERROR: ", "").strip()
    # "[TikTok] 7312…: the message": the site and the video's id say nothing about what went wrong
    text = re.sub(r"^\[[^\]]+\]\s*(?:[^\s:]+:\s*)?", "", text)
    low = text.lower()
    if "drm" in low:
        return RuntimeError("That video is protected (DRM), so it can't be fetched.")
    if "is live" in low or "live event" in low or "live stream" in low:
        return RuntimeError("That is a live stream; paste a link to a finished video.")
    if any(
        w in low
        for w in (
            "private",
            "sign in",
            "log in",
            "logged-in",
            "login",
            "cookies",
            "age-restricted",
            "members only",
        )
    ):
        return RuntimeError(signed_in_still(browser) if browser else SIGN_IN)
    if any(w in low for w in ("not available in your country", "geo restrict", "geo-restrict")):
        return RuntimeError("That video isn't available in your country.")
    if any(w in low for w in ("429", "too many requests", "rate-limit", "rate limit")):
        return RuntimeError("That site is limiting requests right now. Wait a few minutes and try again.")
    if any(
        w in low for w in ("unsupported url", "no video formats", "no video could be found", "no media found")
    ):
        return RuntimeError("No video was found at that link. Check it opens a video in your browser.")
    if any(
        w in low
        for w in ("removed", "deleted", "does not exist", "404", "video unavailable", "not available")
    ):
        return RuntimeError("That video was removed or isn't available any more.")
    if any(
        w in low for w in ("unable to download", "getaddrinfo", "timed out", "connection", "network", "ssl")
    ):
        return RuntimeError("Could not reach that site. Check the link and your connection.")
    first = text.splitlines()[0] if text else ""
    first = re.split(
        r"(?i);?\s*(?:please report this issue|confirm you are on the latest|use --|see\s+https?://)", first
    )[0]
    first = first.strip(" ;,.")
    return RuntimeError(f"{first}." if first else "Could not read that link.")


@method("link.info")
def info(url: str, browser: str | None = None) -> dict[str, Any]:
    """What a link is, without downloading it (`browser`: whose sign-in to use, when the user chose one)."""
    url = check(url)
    browser = browser_of(browser)
    try:
        with _ydl(browser=browser) as ydl:
            data = _one(ydl.extract_info(url, download=False))
    except (ValueError, RuntimeError):
        raise
    except Exception as e:
        raise _friendly(e, browser) from e
    return summary(data, url)


@method("link.download")
def download(url: str, dir: str, ffmpeg: str | None = None, browser: str | None = None) -> dict[str, Any]:
    """A small copy of the link's video in `dir` (about 720p, mp4), with progress notices."""
    url = check(url)
    browser = browser_of(browser)
    out = Path(dir)
    out.mkdir(parents=True, exist_ok=True)

    def hook(d: dict[str, Any]) -> None:
        if d.get("status") != "downloading":
            return
        total = d.get("total_bytes") or d.get("total_bytes_estimate")
        got = d.get("downloaded_bytes") or 0
        if total:
            notify("progress", {"stage": "download", "percent": round(min(99.0, 100.0 * got / total), 1)})
        elif d.get("fragment_count"):
            done = (d.get("fragment_index") or 0) / d["fragment_count"]
            notify("progress", {"stage": "download", "percent": round(min(99.0, 100.0 * done), 1)})

    opts: dict[str, Any] = {
        "merge_output_format": "mp4",
        "outtmpl": str(out / "%(id).60s.%(ext)s"),
        "progress_hooks": [hook],
        "restrictfilenames": True,
        "windowsfilenames": True,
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
        with _ydl(opts, browser) as ydl:
            data = _one(ydl.extract_info(url, download=True))
            path = None
            for f in data.get("requested_downloads") or []:
                path = f.get("filepath") or path
            path = path or ydl.prepare_filename(data)
    except (ValueError, RuntimeError):
        raise
    except Exception as e:
        raise _friendly(e, browser) from e
    if not path or not Path(path).is_file():
        if (data.get("duration") or 0) > MAX_SECONDS:
            raise RuntimeError("That video is too long to learn from (over 3 hours).")
        raise RuntimeError("That video was not downloaded. Check it plays in your browser.")
    notify("progress", {"stage": "download", "percent": 100})
    return {"path": str(path), **summary(data, url)}
