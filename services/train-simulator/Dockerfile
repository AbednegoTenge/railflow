# syntax=docker/dockerfile:1
FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/train-simulator .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/train-simulator /train-simulator
ENV PORT=3008
EXPOSE 3008
USER nonroot:nonroot
ENTRYPOINT ["/train-simulator"]
