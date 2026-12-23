"""Inspect local dev manifests without contacting Kubernetes."""
import subprocess
from pathlib import Path
import yaml

for source in ("lab/dev.yaml", "gitops/dev", "observability"):
    data = (Path(source).read_text() if source.endswith(".yaml") else
            subprocess.check_output(["helm", "template", "review", source], text=True))
    count = 0
    for doc in yaml.safe_load_all(data):
        if not doc:
            continue
        for obj in doc.get("items", [doc]):
            if obj["kind"] == "Secret":
                print(source, "Secret manifest requires review")
            if obj["kind"] != "Deployment":
                continue
            pod = obj["spec"]["template"]["spec"]
            for c in pod["containers"]:
                count += 1
                ctx = c.get("securityContext", {})
                merged = {**pod.get("securityContext", {}), **ctx}
                flags = {
                    "token": pod.get("automountServiceAccountToken") is not False,
                    "root": merged.get("runAsUser") == 0,
                    "nonroot-unset": merged.get("runAsNonRoot") is not True,
                    "escalation": ctx.get("allowPrivilegeEscalation") is not False,
                    "caps": "ALL" not in ctx.get("capabilities", {}).get("drop", []),
                    "mutable": "@sha256:" not in c["image"],
                }
                print(source, c["name"], *[k for k, v in flags.items() if v])
    if not count:
        raise ValueError("No Deployment containers in " + source)
