# The Node base image comes from Google's mirror of Docker Hub's official
# images: Docker Hub and AWS's public ECR both throttle anonymous pulls from
# shared CI runners (ECR answered 429 "Data limit exceeded").
ARG NODE_IMAGE=mirror.gcr.io/library/node:22.22-bookworm-slim
ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs22-debian12:nonroot

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# Optional extra CA for TLS-intercepting proxies (corporate networks):
#   docker build --secret id=ca,src=/path/to/ca.pem .
# Mounted only for this step; never stored in an image layer.
# Also fetches the AWS RDS CA bundle so database TLS is verified (sslmode=verify-full).
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi && \
    npm ci && mkdir -p certs && \
    node -e "fetch('https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem').then(r => { if (!r.ok) throw new Error('RDS CA ' + r.status); return r.text(); }).then(t => require('fs').writeFileSync('certs/rds-global-bundle.pem', t))"

FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# The app's web build (served by the API at /app and /clinic, docs/mobile-app.md).
# Only the web bundle: no Android SDK or Capacitor native steps, no browsers.
FROM ${NODE_IMAGE} AS web
WORKDIR /web
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 PUPPETEER_SKIP_DOWNLOAD=1 CI=true
COPY mobile/package.json mobile/package-lock.json ./
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi && \
    npm ci --no-audit --no-fund
COPY mobile ./
RUN npm run build

# One-off migration task (ECS RunTask before each deploy): applies Prisma
# migrations with the owner role, then the least-privilege app role.
FROM deps AS migrate
COPY infra/sql ./infra/sql
COPY scripts/migrate.mjs ./scripts/migrate.mjs
ENV NODE_EXTRA_CA_CERTS=/app/certs/rds-global-bundle.pem
CMD ["node", "scripts/migrate.mjs"]

# Default target: the API (and scheduled jobs, via a command override).
FROM ${RUNTIME_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV NODE_EXTRA_CA_CERTS=/app/certs/rds-global-bundle.pem
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/certs ./certs
COPY --from=build /app/package.json ./
# World cities for place search (GeoNames, CC BY 4.0).
COPY data ./data
# The web app, served at /app and /clinic.
COPY --from=web /web/dist ./web
ENV WEB_DIR=web
EXPOSE 3000
USER nonroot
CMD ["dist/src/server.js"]
