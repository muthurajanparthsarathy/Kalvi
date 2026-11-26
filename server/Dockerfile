# Kalvi API — production image. Build context: repository root.
#   docker build -f server/Dockerfile -t kalvi-server .
FROM node:20-alpine AS base
RUN apk add --no-cache openssl libc6-compat
WORKDIR /app

# All deps (incl. dev) to compile TypeScript and generate the Prisma client
FROM base AS build
COPY package.json package-lock.json ./
COPY server/package.json server/package.json
COPY client/package.json client/package.json
RUN npm ci --workspace server --include-workspace-root
COPY server server
RUN cd server && npx prisma generate && npx tsc -p tsconfig.build.json

# Production deps only
FROM base AS prod-deps
COPY package.json package-lock.json ./
COPY server/package.json server/package.json
COPY client/package.json client/package.json
RUN npm ci --workspace server --omit=dev && mkdir -p server/node_modules

FROM base AS runtime
ENV NODE_ENV=production
# LMS viewer: LibreOffice turns PowerPoint files into PDFs (src/modules/lms/preview.ts).
# Animation studio: FFmpeg (libx264 + AAC) encodes exported videos (src/animation/render).
RUN apk add --no-cache libreoffice ttf-dejavu ttf-liberation ffmpeg
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/server/node_modules ./server/node_modules
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/server/prisma ./server/prisma
COPY server/package.json ./server/package.json
WORKDIR /app/server
RUN mkdir -p uploads && chown -R node:node /app/server
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:${PORT:-4000}/api/health || exit 1
# Apply pending migrations, then start. (Run migrations from one replica only if you scale out.)
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/index.js"]
