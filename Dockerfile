FROM node:24-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/inventory/package.json packages/inventory/package.json
COPY packages/domain/package.json packages/domain/package.json
RUN npm ci

COPY . .
RUN npm run build

ENV HOST=0.0.0.0
ENV PORT=8787
ENV DENTAX_DB=/data/dentax.sqlite

EXPOSE 8787

CMD ["node", "apps/server/src/index.ts"]
