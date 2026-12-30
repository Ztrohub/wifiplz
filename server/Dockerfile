# API-only image for the WifiPlz server (used by docker-compose.server.yml).
# The Android app is the client; the web app is not included in this image.
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
RUN chown -R node:node /app
USER node
EXPOSE 4000
CMD ["node", "src/index.js"]
