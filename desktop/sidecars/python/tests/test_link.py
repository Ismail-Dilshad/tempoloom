import pytest

from tl_ai import link
from tl_ai.rpc import METHODS


def test_registers_its_methods():
    assert "link.info" in METHODS and "link.download" in METHODS


@pytest.mark.parametrize("url", ["", "http://example.com/v", "file:///C:/x.mp4", "youtube.com/watch?v=1"])
def test_takes_only_https_links(url):
    with pytest.raises(ValueError):
        link.check(url)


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
    assert "private" in str(link._friendly(Exception("ERROR: Private video. Sign in")))
    assert (
        str(link._friendly(Exception("ERROR: Unsupported URL: https://x")))
        == "No video was found at that link."
    )
