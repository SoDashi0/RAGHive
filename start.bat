@echo off
chcp 65001 > nul
title RAGHive - запуск
setlocal
cd /d "%~dp0"

echo ============================================================
echo   RAGHive - запуск окружения
echo   Папка: %CD%
echo ============================================================
echo.

REM ===========================================================================
REM start.bat - double click: checks the environment, starts Qdrant/Ollama
REM where possible, starts the web UI and opens http://localhost:3000.
REM Production mode: start.bat prod  (requires npm run build).
REM ===========================================================================

REM ---------------------------------------------------------------------------
REM [1/6] Node.js and npm
REM ---------------------------------------------------------------------------
where node >nul 2>nul
if errorlevel 1 goto :fail_node
where npm >nul 2>nul
if errorlevel 1 goto :fail_node
echo [1/6] Node.js и npm: OK

REM ---------------------------------------------------------------------------
REM [2/6] Docker and the qdrant container
REM ---------------------------------------------------------------------------
docker info >nul 2>nul
if errorlevel 1 (
  echo [2/6] ВНИМАНИЕ: Docker Desktop не запущен - Qdrant будет недоступен.
  echo       Открой Docker Desktop и перезапусти этот файл, если нужен поиск.
  goto :docker_done
)
docker ps --filter name=qdrant --format "{{.Names}}" | find /I "qdrant" >nul
if not errorlevel 1 (
  echo [2/6] Qdrant: контейнер уже работает
  goto :docker_done
)
docker ps -a --filter name=qdrant --format "{{.Names}}" | find /I "qdrant" >nul
if not errorlevel 1 (
  echo [2/6] Qdrant: контейнер остановлен - запускаю...
  docker start qdrant >nul
  if errorlevel 1 echo       Не удалось запустить контейнер. Проверь Docker Desktop.
) else (
  echo [2/6] ВНИМАНИЕ: контейнера qdrant ещё нет. Создай один раз командой:
  echo       docker run -d --name qdrant -p 6333:6333 -v qdrant_data:/qdrant/storage qdrant/qdrant
)
:docker_done

REM ---------------------------------------------------------------------------
REM [3/6] Ollama - only needed for a local embedder
REM ---------------------------------------------------------------------------
tasklist /FI "IMAGENAME eq ollama.exe" 2>nul | find /I "ollama.exe" >nul
if not errorlevel 1 (
  echo [3/6] Ollama: уже запущена
  goto :ollama_done
)
if exist "%LOCALAPPDATA%\Programs\Ollama\ollama app.exe" (
  echo [3/6] Ollama: запускаю...
  start "" "%LOCALAPPDATA%\Programs\Ollama\ollama app.exe"
) else (
  echo [3/6] ВНИМАНИЕ: Ollama не запущена - при локальном эмбеддере поиск не заработает.
)
:ollama_done

REM ---------------------------------------------------------------------------
REM [4/6] npm dependencies
REM ---------------------------------------------------------------------------
if exist "node_modules" (
  echo [4/6] Зависимости: уже установлены
) else (
  echo [4/6] node_modules нет - ставлю зависимости, это может занять пару минут...
  call npm install
  if errorlevel 1 goto :fail_install
)

REM ---------------------------------------------------------------------------
REM [5/6] Server already running? Then just open the browser.
REM ---------------------------------------------------------------------------
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if not errorlevel 1 (
  echo [5/6] Сервер уже работает на порту 3000 - открываю браузер.
  start "" "http://localhost:3000"
  goto :done
)
echo [5/6] Порт 3000 свободен - запускаю сервер.

REM ---------------------------------------------------------------------------
REM [6/6] Start the web UI and open the browser
REM A background PowerShell waits for port 3000 and opens the page.
REM ---------------------------------------------------------------------------
start "" /min powershell -NoProfile -WindowStyle Hidden -Command "for ($i=0; $i -lt 120; $i++) { try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1', 3000); $c.Close(); Start-Process 'http://localhost:3000'; exit } catch { Start-Sleep -Seconds 1 } }"
echo [6/6] Сервер запускается, браузер откроется сам через несколько секунд.
echo.
echo ============================================================
echo   Остановить: Ctrl+C в этом окне или просто закрой окно.
echo ============================================================
echo.

set "MODE=dev"
if /I "%~1"=="prod" set "MODE=prod"
if /I "%MODE%"=="prod" if not exist ".next\BUILD_ID" (
  echo ВНИМАНИЕ: production-сборки нет - запускаю dev-режим.
  set "MODE=dev"
)

if /I "%MODE%"=="prod" (
  call npm start
) else (
  call npm run dev
)

:done
echo.
echo Консоль завершена.
pause
exit /b 0

REM ===========================================================================
REM Error handling
REM ===========================================================================
:fail_node
echo.
echo ОШИБКА: Node.js или npm не найдены в PATH.
echo Что делать: установи Node.js 20 или новее с https://nodejs.org и запусти снова.
pause
exit /b 1

:fail_install
echo.
echo ОШИБКА: npm install не удался.
echo Что делать: проверь интернет и вывод выше, затем вручную: npm install
pause
exit /b 1
