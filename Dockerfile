FROM node:20-bullseye AS ui
WORKDIR /build
COPY frontend/package*.json frontend/.npmrc ./
RUN npm ci --no-audit --no-fund
COPY frontend ./
RUN npm run build

FROM node:20-bullseye
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY backend/server.js backend/db.js ./
COPY backend/countdowns ./countdowns
COPY --from=ui /build/build /app/frontend/build
ENV PORT=3000 NODE_ENV=production
CMD ["node","server.js"]
