FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY openapi.yaml ./
COPY db ./db
COPY public ./public
COPY src ./src

ENV NODE_ENV=production
ENV PORT=3000
ENV DB_CLIENT=sqlite

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:$PORT/health || exit 1

CMD ["node", "src/server.js"]
