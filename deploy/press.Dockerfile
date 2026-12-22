# The installed publisher builds the "base" stage from the reviewed Dockerfile.
# GitHub supplies files only. No build step runs their contents on this machine.
FROM history-dog-press-base:installed
COPY --chown=65534:65534 press/ /archive/
USER 65534:65534
EXPOSE 8080
CMD ["python3", "-B", "orders/renderer.py", "serve"]
