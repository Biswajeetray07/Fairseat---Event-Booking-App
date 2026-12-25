# The API as a container. "npm run cluster:up" builds it and starts three of them.
FROM node:24-slim
WORKDIR /app

# Only these files decide what gets installed, so changing the code does not install it all again.
# The install also creates the Prisma client, which is why it needs the schema.
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma/schema.prisma ./prisma/
RUN npm ci

COPY tsconfig.json ./
COPY src ./src

USER node
EXPOSE 4000

# Without npm in between, so the server hears when Docker asks it to stop
CMD ["node", "--import", "tsx", "src/server.ts"]
