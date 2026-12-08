FROM node:22-alpine

WORKDIR /app

COPY --chown=node:node package.json ./
COPY --chown=node:node bin/ ./bin/
COPY --chown=node:node src/ ./src/

RUN chmod +x /app/bin/movekit-mcp.js

USER node

ENTRYPOINT ["node", "/app/bin/movekit-mcp.js"]
