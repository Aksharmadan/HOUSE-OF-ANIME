FROM node:26-bookworm-slim
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && apt-get update && apt-get install -y --no-install-recommends postgresql gosu && rm -rf /var/lib/apt/lists/*
ENV PORT=10000
CMD ["sh", "scripts/demo-start.sh"]
