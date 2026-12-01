# ==============================================================================
# Stage 1: Build koma-core WebAssembly module
# ==============================================================================
FROM rust:1-bookworm AS wasm-builder

WORKDIR /app

RUN rustup target add wasm32-unknown-unknown \
    && curl https://rustwasm.github.io/wasm-pack/installer/init.sh -sSf | sh

COPY Cargo.toml ./
COPY crates/koma-core ./crates/koma-core
COPY crates/koma-media/Cargo.toml ./crates/koma-media/Cargo.toml
COPY crates/koma-server/Cargo.toml ./crates/koma-server/Cargo.toml

# Minimal stubs so workspace manifest parses cleanly during wasm-pack build
RUN mkdir -p crates/koma-media/src crates/koma-server/src \
    && echo "pub fn _stub() {}" > crates/koma-media/src/lib.rs \
    && echo "fn main() {}" > crates/koma-server/src/main.rs \
    && mkdir -p web/src/wasm/koma-core \
    && wasm-pack build crates/koma-core --release --target web --out-dir ../../web/src/wasm/koma-core

# ==============================================================================
# Stage 2: Build React + TypeScript + Vite frontend bundle
# ==============================================================================
FROM node:22-bookworm-slim AS web-builder

WORKDIR /app/web

COPY web/package.json web/package-lock.json ./
RUN npm ci

COPY web ./
COPY --from=wasm-builder /app/web/src/wasm/koma-core ./src/wasm/koma-core

RUN npm run build

# ==============================================================================
# Stage 3: Build Rust backend (koma-server + koma-media + koma-core)
# ==============================================================================
FROM rust:1-bookworm AS server-builder

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    pkg-config \
    && rm -rf /var/lib/apt/lists/*

COPY Cargo.toml ./
COPY crates ./crates

RUN cargo build --release -p koma-server

# ==============================================================================
# Stage 4: Minimal production runtime image
# ==============================================================================
FROM debian:bookworm-slim AS runtime

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY --from=server-builder /app/target/release/koma-server /app/koma-server
COPY --from=web-builder /app/web/dist /app/web/dist
COPY assets /app/assets
COPY benchmarks /app/benchmarks

RUN mkdir -p /app/data/media

ENV HOST=0.0.0.0
ENV PORT=3000
ENV DATABASE_URL=sqlite://data/koma.db?mode=rwc
ENV STORAGE_MODE=local
ENV LOCAL_MEDIA_DIR=./data/media
ENV DEMO_MODE=false
ENV OAUTH_MOCK_MODE=false

EXPOSE 3000

CMD ["/app/koma-server"]
