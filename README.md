# OpsPilot AI

Development SRE platform for a single AWS K3s node in Mumbai.
The engine records incidents in PostgreSQL and uses BullMQ for delivery.
Model inference requires explicit opt-in. Recovery requires approved actions.

See [engineering evidence](CLOUD-AUDIT.md), [infrastructure](infra/README.md),
[delivery](gitops/README.md), [storage](gitops/data/README.md) and
[reporting handover](reporting/CLOUD.md).

Run offline checks with Node 24, Python 3, PyYAML and Helm.

```sh
npm run test:ops
npm run aws:cost
node simulations/experiment.test.mjs
python3 -B gitops/data/check.py
```

Cloud deployment requires a reviewed plan, protected GitHub environments,
private image digests and provisioned secrets. Keep reporting suspended
until the single-writer handover. Never commit Terraform state or credentials.
