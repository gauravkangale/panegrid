FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY . .
RUN npm run lint && npm run build
ENV NODE_ENV=production
ENV HOST=0.0.0.0
EXPOSE 10000
USER node
CMD ["node", "--experimental-strip-types", "server.ts"]
