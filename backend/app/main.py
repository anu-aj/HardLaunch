"""HardLaunch API. Run: uvicorn app.main:app --reload (from backend/)."""

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app import jobs
from app.config import get_settings
from app.db import get_engine
from app.events import hub, listen
from app.routers import admin, account, matching, realtime
from hardlaunch.connections import ConnectionError
from hardlaunch.conversations import ConversationError
from hardlaunch.validation import ValidationError


def create_app():
    settings = get_settings()
    if settings.environment == "production":
        if settings.dev_auth:
            raise RuntimeError("HL_DEV_AUTH must be off in production.")
        if not (settings.supabase_url or settings.hs256_enabled):
            raise RuntimeError("Production needs HL_SUPABASE_URL or a strong HL_JWT_SECRET.")
        if settings.storage_backend != "s3":
            raise RuntimeError("Production needs HL_STORAGE_BACKEND=s3.")
    @asynccontextmanager
    async def lifespan(app):
        hub.loop = asyncio.get_running_loop()
        listener = None
        if get_engine().dialect.name == "postgresql":
            ready = asyncio.Event()
            listener = asyncio.create_task(listen(settings.database_url, ready))
            try:
                await asyncio.wait_for(ready.wait(), 10)
            except asyncio.TimeoutError:
                pass  # Keeps retrying in the background; requests still work.
        scheduler = asyncio.create_task(jobs.loop()) if settings.run_jobs else None
        yield
        if scheduler is not None:
            scheduler.cancel()
        if listener is not None:
            listener.cancel()
        hub.loop = None

    app = FastAPI(title="HardLaunch API", version="0.1.0", lifespan=lifespan,
                  docs_url=None if settings.environment == "production" else "/docs")
    app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=False,
                       allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Authorization", "Content-Type"])

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Cache-Control"] = "no-store"
        return response

    # The domain rules raise their own errors; map them to the same statuses as the prototype.
    @app.exception_handler(ValidationError)
    async def validation_error(request, error: ValidationError):
        return JSONResponse({"detail": str(error), "fields": error.errors}, 422)

    @app.exception_handler(ConversationError)
    async def conversation_error(request, error: ConversationError):
        return JSONResponse({"detail": str(error)}, error.status)

    @app.exception_handler(ConnectionError)
    async def connection_error(request, error: ConnectionError):
        payload = dict(error.payload)
        payload["detail"] = payload.pop("error", "That action is not allowed.")
        return JSONResponse(payload, error.status)

    @app.get("/health")
    def health():
        with get_engine().connect() as connection:
            connection.execute(text("SELECT 1"))
        return {"status": "ok"}

    app.include_router(account.router)
    app.include_router(matching.router)
    app.include_router(realtime.router)
    app.include_router(admin.router)
    app.include_router(admin.page)
    return app


app = create_app()
