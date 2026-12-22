FROM oven/bun:1

WORKDIR /app

COPY package.json ./
COPY . .

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV DATA_DIR=/data

EXPOSE 4321

CMD ["bun", "run", "server.ts"]
