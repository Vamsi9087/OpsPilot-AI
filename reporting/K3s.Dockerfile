ARG REPORT_BASE
FROM ${REPORT_BASE}
WORKDIR /app
COPY host.py export.py release.py worker.py k3s.py ./
USER 10001:10001
RUN python3 -B -c "import fcntl, sqlite3, ssl" \
 && gh api --help | grep -q -- '--slurp' \
 && psql --version && gwscli --help >/dev/null
ENTRYPOINT ["python3","-Bu","/app/k3s.py"]
