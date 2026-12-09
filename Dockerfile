# syntax=docker/dockerfile:1

# ---------- dependencies ----------
FROM node:22-alpine AS base
WORKDIR /app
COPY package*.json ./
RUN npm ci

# ---------- build ----------
FROM base AS build
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
RUN npm run build
RUN npm prune --omit=dev

# ---------- tests (dev dependencies included) ----------
FROM base AS test
ENV NODE_ENV=test
COPY tsconfig.json vitest.config.ts ./
COPY src ./src
COPY scripts ./scripts
COPY tests ./tests
COPY migrations ./migrations
COPY public ./public
CMD ["npm", "test"]

# ---------- runtime ----------
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

RUN addgroup -S app && adduser -S app -G app

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY migrations ./migrations
COPY public ./public

USER app
EXPOSE 3000

CMD ["node", "dist/src/server.js"]
