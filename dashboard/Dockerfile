FROM node:24-alpine AS build
RUN apk upgrade --no-cache
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json data.ts style.css ./
COPY pages/ pages/
RUN echo "module.exports = {output: 'standalone'}" > next.config.js && npx --no-install next build

FROM node:24-alpine
RUN apk upgrade --no-cache
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
USER 1000
EXPOSE 3000
CMD ["node", "server.js"]
