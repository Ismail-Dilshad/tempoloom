"""Speech to words on this computer, for captions (as the web editor's local-stt.ts).

Meta's Omnilingual ASR (1,600+ languages, Central Kurdish (Sorani) among them; Apache 2.0) run by sherpa-onnx
(Apache 2.0). Nothing is uploaded. The model hears at most 28 s at a time, so longer audio is cut at
pauses; each word's time comes from the timestamps of the model's tokens. Needs the `speech` extra
(sherpa-onnx, numpy).
"""

from __future__ import annotations

import os
import re
import subprocess
from pathlib import Path
from typing import Any

from .rpc import method, notify

SR = 16000
MAX_CHUNK = 28.0
MIN_CHUNK = 8.0
# The models, best first: the folder names sherpa-onnx gives them.
MODELS = [
    "sherpa-onnx-omnilingual-asr-1600-languages-1B-ctc-v2-int8-2026-02-05",
    "sherpa-onnx-omnilingual-asr-1600-languages-300M-ctc-v2-int8-2026-02-05",
]
SIZES_MB = {MODELS[0]: 751, MODELS[1]: 279}


def model_files(root: str) -> tuple[str, str] | None:
    """The model and token files under `root`: the best model folder found there (or `root` itself)."""
    base = Path(root)
    for d in [*(base / name for name in MODELS), base]:
        if not d.is_dir():
            continue
        onnx = sorted(d.glob("*.int8.onnx")) or sorted(d.glob("*.onnx"))
        if onnx and (d / "tokens.txt").is_file():
            return str(onnx[0]), str(d / "tokens.txt")
    return None


@method("speech.status")
def status(model_dir: str) -> dict[str, Any]:
    """Whether speech can be read here: the runtime and a model (and how big the model to get is)."""
    try:
        import sherpa_onnx  # noqa: F401

        runtime = True
    except ImportError:
        runtime = False
    found = model_files(model_dir)
    return {
        "runtime": runtime,
        "model": Path(found[0]).parent.name if found else None,
        "download_mb": SIZES_MB[MODELS[0]],
    }


def decode(path: str, ffmpeg: str = "ffmpeg") -> Any:
    """Mono 16 kHz samples of any audio or video file."""
    import numpy as np

    out = subprocess.run(
        [ffmpeg, "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(SR), "-f", "f32le", "pipe:1"],
        capture_output=True,
        check=False,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    if out.returncode != 0:
        raise RuntimeError(
            f"Could not read the sound of {Path(path).name}: {out.stderr.decode(errors='replace').strip()}"
        )
    data = out.stdout[: len(out.stdout) - len(out.stdout) % 4]
    return np.frombuffer(data, dtype=np.float32)


def cut_at_pauses(
    x: Any, sr: int = SR, most: float = MAX_CHUNK, least: float = MIN_CHUNK
) -> list[tuple[float, float]]:
    """Pieces of at most `most` seconds, each cut at the quietest 0.2 s between `least` and `most`."""
    import numpy as np

    hop = round(sr * 0.01)
    n = -(-len(x) // hop)
    padded = np.zeros(n * hop, dtype=np.float64)
    padded[: len(x)] = x
    energy = (padded.reshape(n, hop) ** 2).mean(axis=1)
    smooth = np.convolve(energy, np.ones(20), mode="full")[:n]  # the energy over the last 0.2 s
    total = len(x) / sr
    out: list[tuple[float, float]] = []
    s = 0.0
    while s < total - 0.05:
        if total - s <= most:
            out.append((s, total))
            break
        a, b = int((s + least) * 100), min(int((s + most) * 100), n - 1)
        best = a + int(np.argmin(smooth[a : b + 1])) if b >= a else b
        cut = max(s + least, best / 100 - 0.1)
        out.append((s, cut))
        s = cut
    return out


# Scripts written without spaces between words: each character is its own timed unit there.
NO_SPACE = re.compile("[\u3040-\u30ff\u3400-\u9fff\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u0f00-\u0fff]")


def words_from_tokens(
    tokens: list[str], stamps: list[float], offset: float, end: float
) -> list[dict[str, Any]]:
    """Words with times from tokens. Omnilingual's tokens are letters with a space token between words; other
    models use SentencePiece pieces where "▁" starts a word. A word ends where the space after it is."""
    out: list[dict[str, Any]] = []
    cur: dict[str, Any] | None = None

    def close(at: float) -> None:
        nonlocal cur
        if cur and cur["t"].strip():
            out.append({"t": cur["t"], "s": cur["s"], "e": max(cur["s"] + 0.08, min(at, end))})
        cur = None

    for i, t in enumerate(tokens):
        s = offset + (stamps[i] if i < len(stamps) else 0.0)
        if not t.strip():
            close(s)
            continue
        if t.startswith("▁"):
            close(s)
        txt = t.replace("▁", "")
        if not txt:
            continue
        if NO_SPACE.search(txt):
            close(s)
            nxt = offset + stamps[i + 1] if i + 1 < len(stamps) else s + 0.25
            out.append({"t": txt, "s": s, "e": min(end, nxt)})
            continue
        if cur is None:
            cur = {"t": "", "s": s, "last": s}
        cur["t"] += txt
        cur["last"] = s
    if cur is not None:
        close(cur["last"] + 0.25)
    for i, w in enumerate(out):
        nxt = out[i + 1]["s"] if i + 1 < len(out) else w["e"]
        w["e"] = max(w["s"] + 0.05, min(w["e"], nxt))
    return [{**w, "s": round(w["s"], 3), "e": round(w["e"], 3)} for w in out]


def guess_code(text: str) -> str | None:
    """A guess at the language code from the script and its letters (the model itself does not say)."""
    if re.search("[ەڕێۆڵ]", text):
        return "ckb"
    if re.search("[\u0600-\u06ff]", text):
        return "fa" if re.search("[پچژگک]", text) and not re.search("[ةى]", text) else "ar"
    return None


_recognizers: dict[str, Any] = {}


def recognizer(model_dir: str) -> Any:
    found = model_files(model_dir)
    if not found:
        raise RuntimeError(
            f"The speech model is not set up yet (one download, about {SIZES_MB[MODELS[0]]} MB)"
        )
    if found[0] not in _recognizers:
        import sherpa_onnx

        _recognizers[found[0]] = sherpa_onnx.OfflineRecognizer.from_omnilingual_asr_ctc(
            model=found[0], tokens=found[1], num_threads=max(1, min(8, (os.cpu_count() or 2) - 1))
        )
    return _recognizers[found[0]]


@method("speech.transcribe")
def transcribe(path: str, model_dir: str, ffmpeg: str = "ffmpeg") -> dict[str, Any]:
    """The words said in a file, each with its time in the file (seconds). Tells its progress as it goes."""
    import numpy as np

    rec = recognizer(model_dir)
    x = decode(path, ffmpeg)
    chunks = cut_at_pauses(x)
    words: list[dict[str, Any]] = []
    text = ""
    for k, (a, b) in enumerate(chunks):
        notify("progress", {"done": k, "total": len(chunks)})
        seg = x[int(a * SR) : int(b * SR)]
        if not len(seg) or float(np.sqrt(np.mean(seg.astype(np.float64) ** 2))) < 0.003:
            continue  # silence
        stream = rec.create_stream()
        stream.accept_waveform(SR, seg)
        rec.decode_stream(stream)
        r = stream.result
        t = (r.text or "").strip()
        if not t:
            continue
        text += (" " if text else "") + t
        tokens, stamps = list(r.tokens or []), list(r.timestamps or [])
        if tokens and len(stamps) == len(tokens):
            words += words_from_tokens(tokens, stamps, a, b)
        else:
            ws = t.split()
            d = (b - a) / len(ws)
            words += [
                {"t": w, "s": round(a + i * d, 3), "e": round(a + (i + 1) * d, 3)} for i, w in enumerate(ws)
            ]
    notify("progress", {"done": len(chunks), "total": len(chunks)})
    return {"text": text, "words": words, "code": guess_code(text), "seconds": round(len(x) / SR, 3)}
