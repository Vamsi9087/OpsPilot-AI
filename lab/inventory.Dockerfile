FROM node:24-alpine
RUN apk upgrade --no-cache
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY service.cjs .
ENV OTEL_SERVICE_NAME=inventory
USER 1000
CMD ["node", "service.cjs"]
