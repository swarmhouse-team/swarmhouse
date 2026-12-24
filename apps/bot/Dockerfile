FROM node:22-alpine AS build
WORKDIR /repo
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/bot/package.json apps/bot/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm --filter @robots/bot... install --frozen-lockfile --ignore-scripts
COPY packages/shared packages/shared
COPY apps/bot apps/bot
RUN pnpm --filter @robots/shared build && pnpm --filter @robots/bot build && pnpm --filter @robots/bot deploy --legacy --prod --ignore-scripts /opt/bot

FROM node:22-alpine
WORKDIR /app
COPY --from=build /opt/bot/node_modules ./node_modules
COPY --from=build /repo/apps/bot/dist ./dist
USER node
CMD ["node", "dist/main.js"]
