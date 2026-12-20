# syntax=docker/dockerfile:1
# build context is the repo root, the example imports the package source

# built once, same bundle on every arch
FROM --platform=$BUILDPLATFORM oven/bun:1.4 AS build
WORKDIR /app
ENV BUN_INSTALL_CACHE_DIR=/bun-cache
COPY package.json bun.lock ./
COPY example/package.json example/
RUN --mount=type=cache,target=/bun-cache,id=bun-cache,sharing=locked \
    bun install --frozen-lockfile
COPY tsconfig.json ./
COPY src src
COPY example example
RUN bun run build

FROM nginx:alpine-slim
COPY example/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/example/dist /usr/share/nginx/html
