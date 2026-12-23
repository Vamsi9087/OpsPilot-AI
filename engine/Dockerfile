FROM node:24-alpine
RUN apk upgrade --no-cache
WORKDIR /app/engine
COPY engine/package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY engine/*.ts ./
COPY inference/rca.ts /app/inference/
USER 1000
CMD ["node", "main.ts"]
