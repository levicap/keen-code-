# Dashboard (Next.js standalone server). Build context: repository root.
#   docker build -f apps/web/Dockerfile --build-arg NEXT_PUBLIC_API_URL=... .
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY tracker/package.json tracker/
COPY packages/keen-analytics/package.json packages/keen-analytics/
RUN pnpm install --frozen-lockfile --filter @keen/web...
COPY packages/keen-analytics packages/keen-analytics
COPY apps/web apps/web

# Public URLs are compiled into the client bundle.
ARG NEXT_PUBLIC_API_URL=http://localhost:8080
ARG NEXT_PUBLIC_COLLECTOR_URL=http://localhost:8081
ARG NEXT_PUBLIC_BASEMAP_URL=/basemap/world-z5.pmtiles
# The public website's address (canonical links, sitemap, live badge link).
ARG NEXT_PUBLIC_SITE_URL=https://www.getkeen.cc
# Named on the Terms page; empty values show as placeholders.
ARG NEXT_PUBLIC_LEGAL_ENTITY=
ARG NEXT_PUBLIC_LEGAL_JURISDICTION=
ARG NEXT_PUBLIC_LEGAL_EMAIL=
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_COLLECTOR_URL=$NEXT_PUBLIC_COLLECTOR_URL \
    NEXT_PUBLIC_BASEMAP_URL=$NEXT_PUBLIC_BASEMAP_URL \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_LEGAL_ENTITY=$NEXT_PUBLIC_LEGAL_ENTITY \
    NEXT_PUBLIC_LEGAL_JURISDICTION=$NEXT_PUBLIC_LEGAL_JURISDICTION \
    NEXT_PUBLIC_LEGAL_EMAIL=$NEXT_PUBLIC_LEGAL_EMAIL \
    NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @keen/web build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
