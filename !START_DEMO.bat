@echo off
cd /d "%~dp0"

echo ========================================
echo   Nakts maina - Starting local server
echo ========================================
echo.

where python >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Python is not installed or not added to PATH.
    echo Please install Python 3.10+ and check "Add Python to PATH".
    pause
    exit /b 1
)

if exist ".venv\Scripts\python.exe" goto venv_ok

echo [1/4] Creating virtual environment...
python -m venv .venv
if errorlevel 1 (
    echo [ERROR] Failed to create virtual environment.
    pause
    exit /b 1
)

echo [2/4] Installing dependencies from requirements.txt...
".venv\Scripts\python.exe" -m pip install --upgrade pip
".venv\Scripts\pip.exe" install -r requirements.txt
if errorlevel 1 (
    echo [ERROR] Failed to install dependencies.
    pause
    exit /b 1
)

:venv_ok
echo [1/4] Virtual environment found.

echo [3/4] Starting Backend on http://localhost:8000 ...
start "Backend - FastAPI" cmd /k "cd /d "%~dp0" && ".venv\Scripts\python.exe" -m uvicorn backend.main:app --port 8000"

echo [4/4] Starting Frontend on http://localhost:5500 ...
start "Frontend - HTTP Server" cmd /k "cd /d "%~dp0" && ".venv\Scripts\python.exe" -m http.server 5500 --directory frontend"

echo.
echo Opening http://localhost:5500 in your browser...
timeout /t 3 /nobreak >nul
start "" http://localhost:5500

echo.
echo Done! Keep the Backend and Frontend windows open while using the site.
pause