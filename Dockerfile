# Stage 1: Build React frontend with clean deps
FROM node:20 as builder
WORKDIR /app

COPY frontend/package.json ./frontend/
RUN cd frontend && npm install --legacy-peer-deps

COPY frontend ./frontend
RUN cd frontend && npm run build


# Stage 2: Backend server with built frontend
FROM node:20
WORKDIR /app

COPY backend/package*.json ./
RUN npm install
COPY backend .

# Copy built frontend from builder stage
COPY --from=builder /app/frontend/build ./frontend/build

EXPOSE 3000
CMD ["node", "server.js"]
