# syntax=docker/dockerfile:1
FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/tracking-service .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/tracking-service /tracking-service
ENV PORT=3007
EXPOSE 3007
USER nonroot:nonroot
ENTRYPOINT ["/tracking-service"]
