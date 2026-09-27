# One image for all Go services; choose the binary with the container command:
#   api | collector | worker | migrate | seed
# Build context: services/
FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/ ./cmd/...

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/ /usr/local/bin/
USER nonroot:nonroot
ENV KEEN_ENV=prod
EXPOSE 8080 8081
ENTRYPOINT []
CMD ["api"]
