FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8787
ENV DATA_FILE=/data/trips.json
ENV WEB_DIR=/app/dist
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server ./server
COPY --from=builder /app/src ./src
RUN mkdir -p /data
EXPOSE 8787
# one process, no npx: keeps the smallest (256 MB) machine comfortable
CMD ["node", "--import", "tsx", "server/index.ts"]
