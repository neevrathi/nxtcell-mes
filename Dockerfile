# =============================================================================
# Nxtcell MES — production image
# One process: the Node server, which holds the authoritative world, serves the
# client bundle and runs the WebSocket command stream.
# =============================================================================
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev --ignore-scripts || npm install --omit=dev --ignore-scripts
COPY app ./app
COPY build ./build
COPY server-node ./server-node
RUN node build/build.js server

FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data
WORKDIR /app
RUN addgroup -S mes && adduser -S mes -G mes && mkdir -p /data && chown -R mes:mes /data
COPY --from=build --chown=mes:mes /app/node_modules ./node_modules
COPY --from=build --chown=mes:mes /app/app ./app
COPY --from=build --chown=mes:mes /app/build ./build
COPY --from=build --chown=mes:mes /app/server-node ./server-node
COPY --from=build --chown=mes:mes /app/package.json ./package.json
USER mes
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server-node/src/index.js"]
