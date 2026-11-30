# syntax=docker/dockerfile:1.7
# DealsHub data collector: claims queued runs of approved sources from the API and performs them.
# Feeds and APIs need no browser. Playwright browsers are added to the image only when an approved
# source requires rendering pages (none does today).
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_ROOT_USER_ACTION=ignore

WORKDIR /app
RUN useradd --create-home --uid 10001 scraper

COPY pyproject.toml README.md ./
COPY core ./core
COPY models ./models
COPY normalizers ./normalizers
COPY services ./services
COPY sources ./sources
RUN pip install .

USER scraper
HEALTHCHECK --interval=60s --timeout=10s --start-period=20s CMD ["python", "-m", "core.healthcheck"]
CMD ["python", "-m", "services.agent"]
