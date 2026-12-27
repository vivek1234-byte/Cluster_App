import json
import logging
import os
import secrets
import sqlite3
from contextlib import asynccontextmanager, closing
from datetime import datetime, timezone

from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel

from actions import FixRefused, apply_fix
from agent import diagnose

DB_PATH = os.getenv("DB_PATH", "incidents.db")
log = logging.getLogger("uvicorn.error")
bearer = HTTPBearer(auto_error=False)


def require_token(variable):
    def check(sent: HTTPAuthorizationCredentials | None = Depends(bearer)):
        expected = os.environ[variable]
        if sent is None or not secrets.compare_digest(
            sent.credentials.encode(), expected.encode()
        ):
            raise HTTPException(status_code=401, detail="Invalid or missing token")

    return Depends(check)


api_token = require_token("API_TOKEN")
webhook_token = require_token("WEBHOOK_TOKEN")


def connect():
    db = sqlite3.connect(DB_PATH)
    db.row_factory = sqlite3.Row
    return db


@asynccontextmanager
async def lifespan(app: FastAPI):
    for variable in ("API_TOKEN", "WEBHOOK_TOKEN"):
        if len(os.getenv(variable, "")) < 32:
            raise RuntimeError(f"{variable} must be set to at least 32 characters")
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
        db.execute(
            "UPDATE diagnoses SET status = 'failed', error = 'Interrupted by a restart' "
            "WHERE status = 'running'"
        )
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS actions (
                incident_id INTEGER PRIMARY KEY REFERENCES incidents (id),
                decision TEXT NOT NULL,
                status TEXT NOT NULL,
                detail TEXT,
                decided_at TEXT NOT NULL
            )
            """
        )
        db.execute(
            "UPDATE actions SET status = 'failed', "
            "detail = 'Interrupted by a restart, check the deployment' "
            "WHERE status = 'running'"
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
        action = db.execute(
            "SELECT decision, status, detail, decided_at FROM actions WHERE incident_id = ?",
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
    incident["action"] = dict(action) if action else None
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


@app.post("/webhook/alertmanager", dependencies=[webhook_token])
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


@app.get("/incidents", dependencies=[api_token])
def list_incidents():
    with closing(connect()) as db:
        rows = db.execute(
            """
            SELECT i.*, d.status AS diagnosis_status, a.status AS action_status
            FROM incidents i
            LEFT JOIN diagnoses d ON d.incident_id = i.id
            LEFT JOIN actions a ON a.incident_id = i.id
            ORDER BY i.id DESC LIMIT 100
            """
        )
        return [dict(r) for r in rows]


@app.get("/incidents/{incident_id}", dependencies=[api_token])
def get_incident(incident_id: int):
    return load_incident(incident_id)


@app.post("/incidents/{incident_id}/diagnose", status_code=202, dependencies=[api_token])
def retry_diagnosis(incident_id: int, background: BackgroundTasks):
    action = load_incident(incident_id)["action"]
    if action and action["status"] != "failed":
        raise HTTPException(status_code=409, detail="This incident is already decided")
    with closing(connect()) as db, db:
        started = db.execute(
            """
            INSERT INTO diagnoses (incident_id, status) VALUES (?, 'running')
            ON CONFLICT (incident_id) DO UPDATE SET
                status = 'running', result = NULL, error = NULL
            WHERE diagnoses.status != 'running'
            """,
            (incident_id,),
        )
    if started.rowcount == 0:
        raise HTTPException(status_code=409, detail="A diagnosis is already running")
    background.add_task(run_diagnosis, incident_id)
    return {"status": "running"}


def claim_decision(incident_id, decision, status):
    """Record a decision once. Only a failed action can be decided again."""
    with closing(connect()) as db, db:
        claimed = db.execute(
            """
            INSERT INTO actions (incident_id, decision, status, decided_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT (incident_id) DO UPDATE SET
                decision = excluded.decision,
                status = excluded.status,
                detail = NULL,
                decided_at = excluded.decided_at
            WHERE actions.status = 'failed'
            """,
            (incident_id, decision, status, datetime.now(timezone.utc).isoformat()),
        )
    if claimed.rowcount == 0:
        raise HTTPException(status_code=409, detail="This incident is already decided")


@app.post("/incidents/{incident_id}/approve", dependencies=[api_token])
def approve(incident_id: int):
    incident = load_incident(incident_id)
    diagnosis = incident["diagnosis"]
    if incident["status"] != "firing":
        raise HTTPException(status_code=409, detail="This incident is already resolved")
    if diagnosis is None or diagnosis["status"] != "done":
        raise HTTPException(status_code=409, detail="The diagnosis is not finished")
    if diagnosis["action"] == "none":
        raise HTTPException(status_code=409, detail="There is no fix to approve")

    claim_decision(incident_id, "approved", "running")
    try:
        detail = apply_fix(diagnosis["action"], incident["namespace"], diagnosis["deployment"])
        status = "applied"
    except FixRefused as e:
        status, detail = "failed", str(e)
    except Exception as e:
        log.exception("Fix failed for incident %s", incident_id)
        status, detail = "failed", f"{type(e).__name__}: {e}"
    with closing(connect()) as db, db:
        db.execute(
            "UPDATE actions SET status = ?, detail = ? WHERE incident_id = ?",
            (status, detail, incident_id),
        )
    return load_incident(incident_id)


@app.post("/incidents/{incident_id}/reject", dependencies=[api_token])
def reject(incident_id: int):
    load_incident(incident_id)
    claim_decision(incident_id, "rejected", "done")
    return load_incident(incident_id)
