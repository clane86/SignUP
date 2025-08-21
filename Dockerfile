# ---- build stage ----
FROM node:16-bullseye AS builder
WORKDIR /app

# copy source
COPY backend ./backend
COPY frontend ./frontend

# install & build backend deps
RUN cd backend && npm install --production

# install & build frontend
# .npmrc makes npm tolerate react-quill peer range
RUN cd frontend && npm install --legacy-peer-deps && npm run build

# ---- runtime stage ----
FROM node:16-bullseye-slim
ENV NODE_ENV=production
WORKDIR /app

# copy backend and the built frontend
COPY --from=builder /app/backend ./backend
COPY --from=builder /app/frontend/build ./frontend/build

WORKDIR /app/backend
EXPOSE 3000
CMD ["node", "server.js"]
