# One image for all Go services; choose the binary with the container command:
#   api | collector | worker | migrate | seed
# Build context: services/
FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY . .
# One package compiles at a time (-p 1): slower on big machines, but it keeps
# peak memory low enough for small servers (the Anthropic SDK is large).
# Raise with --build-arg GO_BUILD_JOBS=4 when there is RAM to spare.
ARG GO_BUILD_JOBS=1
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build     CGO_ENABLED=0 go build -p ${GO_BUILD_JOBS} -trimpath -ldflags="-s -w" -o /out/ ./cmd/...

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/ /usr/local/bin/
USER nonroot:nonroot
ENV KEEN_ENV=prod
EXPOSE 8080 8081
ENTRYPOINT []
CMD ["api"]
