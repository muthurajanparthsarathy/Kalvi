# Kalvi web — production image (Next.js standalone). Build context: repository root.
#   docker build -f client/Dockerfile --build-arg API_ORIGIN=http://server:4000 -t kalvi-client .
FROM node:20-alpine AS build
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json client/package.json
COPY server/package.json server/package.json
RUN npm ci --workspace client --include-workspace-root
COPY client client
# The animation studio's shared engine (the server renders exports with the same code).
COPY server/src/animation/engine server/src/animation/engine
# /api/* rewrites are resolved at build time — point them at the API service.
ARG API_ORIGIN=http://server:4000
ENV API_ORIGIN=$API_ORIGIN NEXT_TELEMETRY_DISABLED=1
RUN npm run build -w client

FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app/client/.next/standalone ./
COPY --from=build --chown=node:node /app/client/.next/static ./client/.next/static
COPY --from=build --chown=node:node /app/client/public ./client/public
USER node
EXPOSE 3000
CMD ["node", "client/server.js"]
