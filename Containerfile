# syntax=docker/dockerfile:1.7
FROM node:24-alpine AS frontend-build
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM golang:1.27.5-alpine AS backend-build
RUN apk add --no-cache git
WORKDIR /src/backend
COPY backend/go.mod backend/go.sum ./
RUN --mount=type=secret,id=github_token,required=true \
    --mount=type=cache,target=/go/pkg/mod \
    github_token="$(cat /run/secrets/github_token)" \
    && git config --global url."https://x-access-token:${github_token}@github.com/".insteadOf "https://github.com/" \
    && GOPRIVATE=github.com/domainry/* go mod download \
    && rm -f "${HOME}/.gitconfig"
COPY backend/ ./
ARG PRAXIS_CONSOLE_VERSION=development
RUN --mount=type=cache,target=/root/.cache/go-build \
    --mount=type=cache,target=/go/pkg/mod \
    GOWORK=off CGO_ENABLED=0 go build -mod=readonly -trimpath -ldflags "-s -w -X main.version=${PRAXIS_CONSOLE_VERSION}" -o /out/praxis-console ./cmd/runtime

FROM alpine:3.22 AS frontend-package
WORKDIR /frontend
COPY --from=frontend-build /src/frontend/dist/ ./
RUN find . -type f -print | sed 's#^\./##' | LC_ALL=C sort > /tmp/frontend-files.txt \
    && mkdir -p /out /rootfs/app/bin /rootfs/app/backend /rootfs/app/frontend /rootfs/app/data \
    && chown -R 10001:10001 /rootfs/app \
    && tar -cf /out/source-owned-app.tar -T /tmp/frontend-files.txt

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=frontend-package --chown=10001:10001 /rootfs/app /app
WORKDIR /app
COPY --from=backend-build --chown=10001:10001 /out/praxis-console /app/bin/praxis-console
COPY --from=frontend-package --chown=10001:10001 /out/source-owned-app.tar /app/frontend/source-owned-app.tar
COPY --chown=10001:10001 backend/model.json /app/backend/model.json
ENV APP_ENV=production \
    PORT=31800 \
    HTTP_BIND_HOST=0.0.0.0 \
    DATABASE_DRIVER=postgres \
    APP_LOCALE=zh-CN
EXPOSE 31800
USER 10001:10001
ENTRYPOINT ["/app/bin/praxis-console"]
HEALTHCHECK --interval=10s --timeout=2s --retries=6 CMD ["/app/bin/praxis-console", "--healthcheck", "http://127.0.0.1:31800/ready"]

