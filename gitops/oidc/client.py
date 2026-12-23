"""Generate a public kubeconfig or serve a client-go ExecCredential request."""
import base64
import datetime
import json
import os
from pathlib import Path
import sys
import urllib.parse
import urllib.request

AUD = "opspilot-k3s-1508360041-dev"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def credential():
    if not os.getenv("KUBERNETES_EXEC_INFO") or sys.stdout.isatty():
        raise ValueError()
    url = os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"]
    endpoint = urllib.parse.urlsplit(url)
    if endpoint.scheme != "https" or not endpoint.hostname.endswith(".actions.githubusercontent.com"):
        raise ValueError()
    request = urllib.request.Request(url + ("&" if endpoint.query else "?") + "audience=" + AUD,
        headers={"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]})
    with urllib.request.build_opener(NoRedirect).open(request, timeout=10) as response:
        token = json.load(response)["value"]
    # Only schedule refresh here. The API server verifies the signed JWT.
    claims = json.loads(base64.urlsafe_b64decode(token.split(".")[1] + "==="))
    expiry = datetime.datetime.fromtimestamp(claims["exp"] - 30, datetime.timezone.utc)
    if expiry <= datetime.datetime.now(datetime.timezone.utc) or claims["aud"] != AUD:
        raise ValueError()
    return {"kind": "ExecCredential", "apiVersion": "client.authentication.k8s.io/v1",
            "status": {"token": token, "expirationTimestamp": expiry.strftime("%Y-%m-%dT%H:%M:%SZ")}}


def config():
    ca = os.environ["DEV_K3S_CA_B64"]
    if not base64.b64decode(ca, validate=True).startswith(b"-----BEGIN CERTIFICATE-----"):
        raise ValueError()
    plugin = {"apiVersion": "client.authentication.k8s.io/v1", "interactiveMode": "Never",
              "command": sys.executable, "args": ["-I", str(Path(__file__).resolve()), "credential"]}
    return {"apiVersion": "v1", "kind": "Config", "current-context": "dev",
            "clusters": [{"name": "dev", "cluster": {"server": "https://127.0.0.1:6443",
                                                      "certificate-authority-data": ca}}],
            "users": [{"name": "github", "user": {"exec": plugin}}],
            "contexts": [{"name": "dev", "context": {"cluster": "dev", "user": "github"}}]}


if __name__ == "__main__":
    try:
        print(json.dumps({"config": config, "credential": credential}[sys.argv[1]]()))
    except Exception:
        sys.exit("K3s sign-in failed. Check the public CA and GitHub OIDC access.")
