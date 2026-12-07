FROM rust:1.96-bookworm AS build
WORKDIR /src
COPY rust/server/Cargo.toml rust/server/Cargo.lock ./
COPY rust/server/src ./src
RUN cargo build --locked --release

FROM python:3.12-slim-bookworm
ARG TORCH_DEVICE=cpu
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_NO_CACHE_DIR=1     TRANSQORA_BIND=0.0.0.0:8000 TRANSQORA_PYTHONPATH=/app TRUST_PROXY=true
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 ca-certificates     && rm -rf /var/lib/apt/lists/* && useradd --create-home --uid 10001 app     && mkdir -p /data /models && chown app:app /data /models
COPY backend/requirements.lock backend/requirements.gpu.lock ./
RUN if [ "$TORCH_DEVICE" = cpu ]; then        pip install --index-url https://download.pytorch.org/whl/cpu torch==2.15.0 && pip install -r requirements.lock;     elif [ "$TORCH_DEVICE" = cuda ]; then        pip install -r requirements.gpu.lock && python -c "import torch; assert torch.version.cuda is not None";     else exit 1; fi && pip check
COPY backend/app ./app
COPY backend/scripts ./scripts
COPY backend/migrations ./migrations
COPY backend/alembic.ini ./
COPY --from=build /src/target/release/transqora-server /usr/local/bin/transqora-server
USER app
EXPOSE 8000
CMD ["transqora-server"]
