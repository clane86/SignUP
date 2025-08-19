# ---------- Stage 1: build React frontend ----------
FROM node:20 AS builder
WORKDIR /app

# Install deps (tolerate peer issues while we migrate)
COPY frontend/package*.json ./frontend/
RUN cd frontend && (npm ci --legacy-peer-deps || npm install --legacy-peer-deps)

# Build
COPY frontend ./frontend
RUN cd frontend && npm run build

# ---------- Stage 2: backend runtime with built frontend ----------
FROM node:20
WORKDIR /app/backend

# Backend deps
COPY backend/package*.json ./
RUN (npm ci || npm install)

# Backend source
COPY backend ./

# Bring in the built frontend at /app/frontend/build
COPY --from=builder /app/frontend/build /app/frontend/build

EXPOSE 3000
CMD ["node", "server.js"]
