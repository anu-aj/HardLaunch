# Build from the repository root: docker build -f backend/Dockerfile .
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv
COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY hardlaunch hardlaunch
COPY backend backend
WORKDIR /srv/backend
RUN useradd --system app && mkdir -p /srv/media && chown -R app /srv
USER app
EXPOSE 8080
# Apply migrations, then serve.
CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port 8080 --proxy-headers"]
