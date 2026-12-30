FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY scripts ./scripts
COPY portable/database.js ./portable/database.js
COPY app ./app
COPY next.config.mjs postcss.config.mjs ./
COPY public ./public
COPY server ./server
COPY tests ./tests
RUN npm test

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app/out ./out
COPY --from=build /app/server ./server
COPY --from=build /app/package.json ./
RUN mkdir -p /app/data && chown node:node /app/data
USER node
ENV HOST=0.0.0.0 PORT=3000 DATA_DIR=/app/data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/local.js"]
