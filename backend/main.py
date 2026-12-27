import json
import logging
import os
import sqlite3
from contextlib import asynccontextmanager, closing

from fastapi import BackgroundTasks, FastAPI, HTTPException
from pydantic import BaseModel

from agent import diagnose

DB_PATH = os.getenv("DB_PATH", "incidents.db")
log = logging.getLogger("uvicorn.error")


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
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS diagnoses (
                incident_id INTEGER PRIMARY KEY REFERENCES incidents (id),
                status TEXT NOT NULL,
                result TEXT,
                error TEXT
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


def load_incident(incident_id):
    with closing(connect()) as db:
        row = db.execute(
            "SELECT * FROM incidents WHERE id = ?", (incident_id,)
        ).fetchone()
        found = db.execute(
            "SELECT status, result, error FROM diagnoses WHERE incident_id = ?",
            (incident_id,),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Incident not found")
    incident = dict(row)
    incident["diagnosis"] = None
    if found:
        incident["diagnosis"] = {
            "status": found["status"],
            "error": found["error"],
            **json.loads(found["result"] or "{}"),
        }
    return incident


def run_diagnosis(incident_id):
    try:
        outcome = ("done", json.dumps(diagnose(load_incident(incident_id))), None)
    except Exception as e:
        log.exception("Diagnosis failed for incident %s", incident_id)
        outcome = ("failed", None, f"{type(e).__name__}: {e}")
    with closing(connect()) as db, db:
        db.execute(
            "UPDATE diagnoses SET status = ?, result = ?, error = ? WHERE incident_id = ?",
            (*outcome, incident_id),
        )


@app.get("/healthz")
def healthz():
    return {"status": "ok"}


@app.post("/webhook/alertmanager")
def receive_alerts(payload: AlertmanagerPayload, background: BackgroundTasks):
    new_ids = []
    with closing(connect()) as db, db:
        for a in payload.alerts:
            resolved_at = a.endsAt if a.status == "resolved" else None
            incident_id = db.execute(
                """
                INSERT INTO incidents (fingerprint, alertname, namespace, pod,
                    severity, summary, status, started_at, resolved_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (fingerprint, started_at) DO UPDATE SET
                    status = excluded.status,
                    resolved_at = excluded.resolved_at
                RETURNING id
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
            ).fetchone()["id"]
            if a.status == "firing":
                added = db.execute(
                    "INSERT OR IGNORE INTO diagnoses (incident_id, status) VALUES (?, 'running')",
                    (incident_id,),
                )
                if added.rowcount == 1:
                    new_ids.append(incident_id)
    for incident_id in new_ids:
        background.add_task(run_diagnosis, incident_id)
    return {"received": len(payload.alerts)}


@app.get("/incidents")
def list_incidents():
    with closing(connect()) as db:
        rows = db.execute("SELECT * FROM incidents ORDER BY id DESC LIMIT 100")
        return [dict(r) for r in rows]


@app.get("/incidents/{incident_id}")
def get_incident(incident_id: int):
    return load_incident(incident_id)


@app.post("/incidents/{incident_id}/diagnose", status_code=202)
def retry_diagnosis(incident_id: int, background: BackgroundTasks):
    load_incident(incident_id)
    with closing(connect()) as db, db:
        db.execute(
            "INSERT OR REPLACE INTO diagnoses (incident_id, status) VALUES (?, 'running')",
            (incident_id,),
        )
    background.add_task(run_diagnosis, incident_id)
    return {"status": "running"}
