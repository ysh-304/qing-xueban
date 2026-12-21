FROM node:22-slim

WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev

COPY src ./src
RUN mkdir -p /app/data

ENV PORT=3780
ENV HOST=0.0.0.0
ENV DB_PATH=/app/data/qingxueban.db

EXPOSE 3780
CMD ["node", "src/index.mjs"]
