# ---- build stage ----
FROM node:16-bullseye AS builder
WORKDIR /app

# Copy source
COPY backend ./backend
COPY frontend ./frontend

# Install backend deps (prefer lockfile; fall back to install)
RUN cd backend && (npm ci --omit=dev || npm install --omit=dev)

# Install + build frontend (prefer lockfile; fall back to install)
# .npmrc in frontend/ (legacy-peer-deps=true) will be honored automatically
RUN cd frontend && (npm ci || npm install --legacy-peer-deps) && npm run build

# ---- runtime stage ----
FROM node:16-bullseye-slim
ENV NODE_ENV=production
WORKDIR /app

# Copy backend and the built frontend
COPY --from=builder /app/backend ./backend
COPY --from=builder /app/frontend/build ./frontend/build

WORKDIR /app/backend
EXPOSE 3000
CMD ["node", "server.js"]
