@echo off
REM Build, tag, and push news-aggregator to the local registry named in LOCAL_REGISTRY (host:port)
IF "%LOCAL_REGISTRY%"=="" (ECHO LOCAL_REGISTRY is not set & EXIT /B 1)
SET IMAGE_NAME=%LOCAL_REGISTRY%/news-aggregator:local
cd /d %~dp0\..\
echo Building image %IMAGE_NAME% from %CD%
docker build -t %IMAGE_NAME% .
echo Pushing to local registry
docker push %IMAGE_NAME%
echo Done.
