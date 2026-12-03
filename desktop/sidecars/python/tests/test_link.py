import pytest

from tl_ai import link
from tl_ai.rpc import METHODS


def test_registers_its_methods():
    assert "link.info" in METHODS and "link.download" in METHODS


@pytest.mark.parametrize(
    "url",
    [
        "",
        "just words",
        "file:///C:/x.mp4",
        "https://localhost/v.mp4",
        "http://192.168.1.4/v.mp4",
        "name@mail.com",
    ],
)
def test_refuses_what_is_not_a_web_link(url):
    with pytest.raises(ValueError):
        link.check(url)


@pytest.mark.parametrize(
    ("pasted", "found"),
    [
        ("https://www.tiktok.com/@a/video/1", "https://www.tiktok.com/@a/video/1"),
        ("youtube.com/watch?v=1", "https://youtube.com/watch?v=1"),
        ("www.instagram.com/reel/Ab1/", "https://www.instagram.com/reel/Ab1/"),
        ("http://example.com/clip.mp4", "http://example.com/clip.mp4"),
        ("Look at this! https://fb.watch/abc/ (so good)", "https://fb.watch/abc/"),
        ("  https://youtu.be/x?si=2.\n", "https://youtu.be/x?si=2"),
    ],
)
def test_finds_the_link_in_what_was_pasted(pasted, found):
    assert link.check(pasted) == found


def test_summarises_what_the_link_is():
    info = {
        "title": "How I edit",
        "uploader": "Ana",
        "extractor_key": "Youtube",
        "duration": 312,
        "requested_formats": [{"filesize": 1000}, {"filesize_approx": 500}],
        "thumbnail": "http://insecure/t.jpg",
        "thumbnails": [{"url": "https://i/1.jpg"}, {"url": "https://i/2.jpg"}],
        "license": "Creative Commons Attribution license (reuse allowed)",
        "webpage_url": "https://www.youtube.com/watch?v=x",
    }
    s = link.summary(info, "https://youtu.be/x")
    assert s["title"] == "How I edit" and s["creator"] == "Ana" and s["site"] == "Youtube"
    assert s["size"] == 1500 and s["duration"] == 312
    assert s["thumbnail"] == "https://i/2.jpg"
    assert s["page"] == "https://www.youtube.com/watch?v=x"


def test_says_plainly_why_a_link_failed():
    def why(text):
        return str(link._friendly(Exception(text)))

    assert why("ERROR: Private video. Sign in") == link.SIGN_IN
    assert "Turn on Use my browser's sign-in" in link.SIGN_IN
    assert why("ERROR: [vimeo] 5: The web client only works when logged-in. Use --cookies") == link.SIGN_IN
    assert why("ERROR: Unsupported URL: https://x").startswith("No video was found at that link.")
    assert why("ERROR: [TikTok] 1: HTTP Error 429: Too Many Requests").startswith("That site is limiting")
    assert (
        why("ERROR: [x] 1: Something odd; please report this issue on https://github.com") == "Something odd."
    )


def test_reads_no_error_into_a_video_id():
    text = "ERROR: [facebook] 274175099429670: Something odd"
    assert str(link._friendly(Exception(text))) == "Something odd."
    assert "limiting" not in str(link._friendly(Exception("ERROR: [youtube] a4291: Video unavailable")))


def test_names_untitled_posts_by_their_text():
    info = {"title": "Video by ana", "description": "My best cut\nmore", "extractor_key": "Generic"}
    s = link.summary(info, "https://a.b/c")
    assert s["title"] == "My best cut" and s["site"] == "Web video"


def test_drops_counts_from_facebook_titles():
    info = {"title": "119 reactions · 1.4K shares | Asif on the road", "extractor_key": "Facebook"}
    assert link.summary(info, "https://facebook.com/x")["title"] == "Asif on the road"


def test_signs_in_only_with_a_known_browser():
    assert link.browser_of(None) is None and link.browser_of("") is None
    assert link.browser_of(" Firefox ") == "firefox"
    with pytest.raises(ValueError):
        link.browser_of("netscape")
    assert link._ydl(browser="firefox").params["cookiesfrombrowser"] == ("firefox",)
    assert "cookiesfrombrowser" not in link._ydl().params


def test_says_why_a_sign_in_did_not_help():
    still = str(link._friendly(Exception("ERROR: [vimeo] 1: only works when logged-in"), "edge"))
    assert still.startswith("That video still needs a sign-in. Sign in to the site in Edge")
    assert "Firefox works best" in still
    assert "Firefox works best" not in str(link._friendly(Exception("login required"), "firefox"))


class CookieLoadError(Exception):
    pass


def _cookie_error(cause: Exception) -> Exception:
    try:
        try:
            raise cause
        except Exception as inner:
            raise CookieLoadError("failed to load cookies") from inner
    except CookieLoadError as e:
        return e


def test_says_why_the_browser_sign_in_could_not_be_read():
    locked = _cookie_error(PermissionError("Could not copy Chrome cookie database"))
    assert str(link._friendly(locked, "chrome")) == (
        "Close Chrome and try again: it keeps its sign-ins locked while it's open."
    )
    missing = _cookie_error(FileNotFoundError("could not find firefox cookies database"))
    assert str(link._friendly(missing, "firefox")).startswith("Firefox doesn't seem to be set up")
    other = _cookie_error(ValueError("odd"))
    assert str(link._friendly(other, "brave")).startswith("Couldn't read your sign-in from Brave.")
