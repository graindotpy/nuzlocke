# syntax=docker/dockerfile:1

FROM mcr.microsoft.com/dotnet/sdk:10.0.302 AS build
WORKDIR /src

COPY PkhexParser.csproj packages.lock.json ./
COPY PkhexParser.Tests/PkhexParser.Tests.csproj PkhexParser.Tests/packages.lock.json ./PkhexParser.Tests/
RUN dotnet restore PkhexParser.Tests/PkhexParser.Tests.csproj --locked-mode

COPY . ./
RUN dotnet test PkhexParser.Tests/PkhexParser.Tests.csproj -c Release --no-restore
RUN dotnet publish PkhexParser.csproj \
    -c Release \
    -r linux-x64 \
    --self-contained true \
    --no-restore \
    -p:DebugType=None \
    -p:DebugSymbols=false \
    -o /app/publish

FROM mcr.microsoft.com/dotnet/runtime-deps:10.0.10 AS final
WORKDIR /app
COPY --from=build /app/publish ./
USER $APP_UID
ENTRYPOINT ["./NuzlockeApp.PkhexParser"]
