# The AI worker. Build from desktop/: docker build -f services/ai-worker/Dockerfile .
# For GPU jobs, use a CUDA base image and run with --gpus all (step 7).
FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
WORKDIR /app
COPY sidecars/python ./sidecars/python
COPY services/ai-worker ./services/ai-worker
RUN useradd --system --uid 10001 tempoloom && cd services/ai-worker && uv sync --frozen --no-dev
USER tempoloom
WORKDIR /app/services/ai-worker
CMD ["/app/services/ai-worker/.venv/bin/tl-ai-worker"]
