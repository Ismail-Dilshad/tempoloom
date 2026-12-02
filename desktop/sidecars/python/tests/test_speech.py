import io
import json

import pytest

from tl_ai import speech
from tl_ai.rpc import METHODS, serve


def test_makes_words_from_letter_tokens_ending_at_the_space():
    tokens = ["h", "i", " ", "t", "h", "e", "r", "e"]
    stamps = [0.0, 0.1, 0.3, 0.5, 0.6, 0.7, 0.8, 0.9]
    assert speech.words_from_tokens(tokens, stamps, 10.0, 12.0) == [
        {"t": "hi", "s": 10.0, "e": 10.3},
        {"t": "there", "s": 10.5, "e": 11.15},
    ]


def test_makes_words_from_sentencepiece_tokens():
    words = speech.words_from_tokens(["▁hel", "lo", "▁you"], [0.0, 0.2, 0.6], 0.0, 1.0)
    assert [w["t"] for w in words] == ["hello", "you"]
    assert words[0]["e"] == 0.6


def test_guesses_kurdish_and_arabic_script_languages():
    assert speech.guess_code("سڵاو لە هەمووان") == "ckb"
    assert speech.guess_code("مرحبا بكم") == "ar"
    assert speech.guess_code("hello") is None


def test_cuts_long_audio_at_the_quietest_moment():
    np = pytest.importorskip("numpy")
    sr = 100  # a low rate keeps the test fast; cuts work in hundredths of a second
    x = np.ones(sr * 40, dtype=np.float32) * 0.5
    x[sr * 15 : sr * 15 + 30] = 0.0  # a pause at 15 s
    chunks = speech.cut_at_pauses(x, sr=sr)
    assert len(chunks) == 2
    assert 14.8 < chunks[0][1] < 15.4
    assert chunks[1][1] == 40.0


def test_finds_the_best_model_and_says_when_there_is_none(tmp_path):
    assert speech.model_files(str(tmp_path)) is None
    small = tmp_path / speech.MODELS[1]
    small.mkdir()
    (small / "model.int8.onnx").write_bytes(b"x")
    (small / "tokens.txt").write_text("a 0")
    assert speech.model_files(str(tmp_path))[0].endswith("model.int8.onnx")
    status = speech.status(str(tmp_path))
    assert status["model"] == speech.MODELS[1]


def test_progress_notices_come_before_the_reply(monkeypatch):
    def fake(path: str, model_dir: str, ffmpeg: str = "ffmpeg"):
        speech.notify("progress", {"done": 0, "total": 1})
        return {"text": "", "words": []}

    monkeypatch.setitem(METHODS, "speech.transcribe", fake)
    out = io.StringIO()
    serve(
        io.StringIO(
            '{"jsonrpc":"2.0","id":1,"method":"speech.transcribe","params":{"path":"a","model_dir":"b"}}\n'
        ),
        out,
    )
    lines = [json.loads(line) for line in out.getvalue().splitlines()]
    assert lines[0] == {"jsonrpc": "2.0", "method": "progress", "params": {"done": 0, "total": 1}}
    assert lines[1]["id"] == 1
