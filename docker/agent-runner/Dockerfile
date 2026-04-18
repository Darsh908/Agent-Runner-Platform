FROM node:20-bookworm-slim

WORKDIR /runner

# Minimal hardening: run as non-root (provided by official node image)
USER node

COPY --chown=node:node scripts/agent-runner.cjs /runner/agent-runner.cjs

# The agent code will be volume-mounted at /workspace
WORKDIR /workspace

