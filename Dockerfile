# syntax=docker/dockerfile:1

FROM mcr.microsoft.com/dotnet/sdk:10.0.302-noble AS parser-build
WORKDIR /src

COPY tools/pkhex-parser/PkhexParser.csproj tools/pkhex-parser/packages.lock.json ./
COPY tools/pkhex-parser/PkhexParser.Tests/PkhexParser.Tests.csproj tools/pkhex-parser/PkhexParser.Tests/packages.lock.json ./PkhexParser.Tests/
RUN dotnet restore PkhexParser.Tests/PkhexParser.Tests.csproj --locked-mode

COPY tools/pkhex-parser/ ./
RUN dotnet test PkhexParser.Tests/PkhexParser.Tests.csproj -c Release --no-restore
RUN dotnet publish PkhexParser.csproj \
    -c Release \
    -r linux-x64 \
    --self-contained true \
    -p:PublishSingleFile=true \
    -p:DebugType=None \
    -p:DebugSymbols=false \
    -p:RestoreLockedMode=true \
    -o /parser

FROM node:22.17.1-bookworm-slim AS web-build
WORKDIR /app

RUN npm install --global yarn@1.22.22
COPY package.json yarn.lock .npmrc ./
RUN yarn install --frozen-lockfile

COPY . ./
RUN yarn build

FROM node:22.17.1-bookworm-slim AS final
WORKDIR /app

RUN apt-get update \
    && apt-get install --yes --no-install-recommends \
      ca-certificates \
      libc6 \
      libgcc-s1 \
      libgssapi-krb5-2 \
      libicu72 \
      libssl3 \
      libstdc++6 \
      tzdata \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global yarn@1.22.22

COPY package.json yarn.lock .npmrc ./
RUN yarn install --frozen-lockfile --production=true && yarn cache clean

COPY --from=web-build --chown=node:node /app/build ./build
COPY --chown=node:node migrations ./migrations
COPY --chown=node:node src/lib/server/soullink/db.js ./src/lib/server/soullink/db.js
COPY --from=parser-build --chown=node:node /parser ./pkhex-parser
RUN chmod 0555 /app/pkhex-parser/NuzlockeApp.PkhexParser

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    BODY_SIZE_LIMIT=8388608 \
    SAV_IMPORT_MAX_BYTES=8388608 \
    SAV_IMPORT_MAX_CONCURRENT=2 \
    SAV_IMPORT_UPLOAD_TIMEOUT_MS=30000 \
    SAV_IMPORT_TIMEOUT_MS=20000 \
    PKHEX_PARSER_PATH=/app/pkhex-parser/NuzlockeApp.PkhexParser

EXPOSE 3000
USER node

CMD ["sh", "-c", "yarn db:migrate && exec yarn start"]
