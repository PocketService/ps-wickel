FROM node:22-alpine AS build
WORKDIR /app
# better-sqlite3: Build-Tools als Rückfall, falls kein musl-Prebuild passt
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM alpine:3.22 AS assets
RUN apk add --no-cache curl tar
COPY scripts/karten-assets.sh /
RUN sh /karten-assets.sh /karte-assets

FROM node:22-alpine
ENV NODE_ENV=production
ARG GIT_SHA=dev
ENV GIT_SHA=$GIT_SHA
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY public ./public
COPY --from=assets /karte-assets ./karte-assets
USER node
EXPOSE 8080
CMD ["node", "src/server.js"]
