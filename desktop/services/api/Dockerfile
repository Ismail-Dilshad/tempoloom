# The online service. Build from desktop/: docker build -f services/api/Dockerfile .
FROM rust:1-slim AS build
WORKDIR /src
COPY . .
RUN cargo build --release --locked -p tl-api

FROM debian:stable-slim
RUN useradd --system --uid 10001 tempoloom
COPY --from=build /src/target/release/tl-api /usr/local/bin/tl-api
USER tempoloom
ENV TL_API_ADDR=0.0.0.0:8787
EXPOSE 8787
CMD ["tl-api"]
