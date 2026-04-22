How to run

Run: npm run dev

Open Other terminal & paste below commands

set DATABASE_URL=postgres://postgres:admin@localhost:5432/web_ide_demo
set AGENT_RUN_TIMEOUT_MS=180000   #optional
npm run worker:agents

How to build image
npm run docker:agent-runner:build
