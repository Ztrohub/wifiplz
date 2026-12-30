# Production image for the WifiPlz API and web app.
# Stage 1 builds the web app (client/dist). Stage 2 runs the API, which also serves client/dist
# from the same origin (see server/src/index.js).

FROM node:22-alpine AS web
WORKDIR /build/client
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client/ ./
ARG VITE_GOOGLE_CLIENT_ID=
ENV VITE_API_URL=/api
ENV VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID
RUN npx vite build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server/src ./src
COPY --from=web /build/client/dist /app/client/dist
RUN chown -R node:node /app
USER node
EXPOSE 4000
CMD ["node", "src/index.js"]
