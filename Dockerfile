# Base images come from AWS's public mirror of Docker Hub's official images,
# which avoids Docker Hub's anonymous pull rate limits (CI and ECS alike).
ARG NODE_IMAGE=public.ecr.aws/docker/library/node:22.22-bookworm-slim
ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs22-debian12:nonroot

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# Optional extra CA for TLS-intercepting proxies (corporate networks):
#   docker build --secret id=ca,src=/path/to/ca.pem .
# Mounted only for this step; never stored in an image layer.
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi && npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM ${RUNTIME_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./
EXPOSE 3000
USER nonroot
CMD ["dist/src/server.js"]
