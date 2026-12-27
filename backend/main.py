import os
import sqlite3
from contextlib import asynccontextmanager, closing

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

DB_PATH = os.getenv("DB_PATH", "incidents.db")


def connect():
    db = sqlite3.connect(DB_PATH)
    db.row_factory = sqlite3.Row
    return db


@asynccontextmanager
async def lifespan(app: FastAPI):
    with closing(connect()) as db, db:
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS incidents (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                fingerprint TEXT NOT NULL,
                alertname TEXT NOT NULL,
                namespace TEXT NOT NULL,
                pod TEXT NOT NULL,
                severity TEXT NOT NULL,
                summary TEXT NOT NULL,
                status TEXT NOT NULL,
                started_at TEXT NOT NULL,
                resolved_at TEXT,
                UNIQUE (fingerprint, started_at)
            )
            """
        )
    yield


app = FastAPI(title="Self-Healing K8s API", lifespan=lifespan)


class Alert(BaseModel):
    status: str
    labels: dict[str, str]
    annotations: dict[str, str] = {}
    startsAt: str
    endsAt: str
    fingerprint: str


class AlertmanagerPayload(BaseModel):
    alerts: list[Alert]


@app.get("/healthz")
def healthz():
    return {"status": "ok"}


@app.post("/webhook/alertmanager")
def receive_alerts(payload: AlertmanagerPayload):
    with closing(connect()) as db, db:
        for a in payload.alerts:
            resolved_at = a.endsAt if a.status == "resolved" else None
            db.execute(
                """
                INSERT INTO incidents (fingerprint, alertname, namespace, pod,
                    severity, summary, status, started_at, resolved_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (fingerprint, started_at) DO UPDATE SET
                    status = excluded.status,
                    resolved_at = excluded.resolved_at
                """,
                (
                    a.fingerprint,
                    a.labels.get("alertname", "unknown"),
                    a.labels.get("namespace", ""),
                    a.labels.get("pod", ""),
                    a.labels.get("severity", "none"),
                    a.annotations.get("summary", ""),
                    a.status,
                    a.startsAt,
                    resolved_at,
                ),
            )
    return {"received": len(payload.alerts)}


@app.get("/incidents")
def list_incidents():
    with closing(connect()) as db:
        rows = db.execute("SELECT * FROM incidents ORDER BY id DESC LIMIT 100")
        return [dict(r) for r in rows]


@app.get("/incidents/{incident_id}")
def get_incident(incident_id: int):
    with closing(connect()) as db:
        row = db.execute(
            "SELECT * FROM incidents WHERE id = ?", (incident_id,)
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Incident not found")
    return dict(row)
