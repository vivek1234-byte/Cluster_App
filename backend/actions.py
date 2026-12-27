from datetime import datetime, timezone

from kubernetes import client as k8s

from agent import load_cluster_config

REVISION = "deployment.kubernetes.io/revision"


class FixRefused(Exception):
    """The fix is unsafe or no longer needed."""


def revision(rs):
    return int((rs.metadata.annotations or {}).get(REVISION, 0))


def ready(rs):
    return rs.status.ready_replicas or 0


def apply_fix(action, namespace, name):
    load_cluster_config()
    apps = k8s.AppsV1Api()
    deployment = apps.read_namespaced_deployment(name, namespace)
    owned = [
        rs
        for rs in apps.list_namespaced_replica_set(namespace).items
        if any(o.uid == deployment.metadata.uid for o in rs.metadata.owner_references or [])
    ]
    if not owned:
        raise FixRefused(f"{name} has no revisions")

    # Rolling back a healthy deployment could bring the broken version back.
    current = max(owned, key=revision)
    if ready(current) >= deployment.spec.replicas:
        raise FixRefused(f"{name} is already healthy")

    if action == "restart":
        now = datetime.now(timezone.utc).isoformat()
        annotations = {"kubectl.kubernetes.io/restartedAt": now}
        apps.patch_namespaced_deployment(
            name, namespace,
            {"spec": {"template": {"metadata": {"annotations": annotations}}}},
        )
        return f"Restarted {name}"

    if action == "rollback":
        older = [rs for rs in owned if rs is not current]
        if not older:
            raise FixRefused(f"{name} has no earlier revision")
        # Prefer a revision that is still serving, then the most recent one.
        target = max(older, key=lambda rs: (ready(rs) > 0, revision(rs)))
        template = k8s.ApiClient().sanitize_for_serialization(target.spec.template)
        template["metadata"]["labels"].pop("pod-template-hash", None)
        apps.patch_namespaced_deployment(
            name, namespace,
            [
                # Fails if someone changed the deployment since we read it.
                {"op": "test", "path": "/metadata/generation", "value": deployment.metadata.generation},
                {"op": "replace", "path": "/spec/template", "value": template},
            ],
        )
        images = ", ".join(c.image for c in target.spec.template.spec.containers)
        return f"Rolled back {name} to revision {revision(target)} ({images})"

    raise FixRefused(f"Unknown action: {action}")
