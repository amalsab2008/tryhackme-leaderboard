@echo off
title TryHackMe Progress Tracker Bootstrapper
echo ===================================================
echo   Starting TryHackMe Progress Tracker Dashboard...
echo ===================================================

:: Check if Python is installed
python --version >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Python is not installed or not in system PATH.
    echo Please install Python 3.x and check 'Add Python to PATH'.
    pause
    exit /b
)

:: Create Virtual Environment if not exists
if not exist .venv (
    echo [INFO] Creating Python virtual environment...
    python -m venv .venv
)

:: Activate Virtual Environment & Install requirements
echo [INFO] Activating virtual environment and installing packages...
call .venv\Scripts\activate.bat
python -m pip install --upgrade pip
pip install -r requirements.txt

:: Launch Backend (which serves Frontend)
echo [SUCCESS] Backend server started successfully!
echo Open your browser and go to: http://localhost:5000
echo ===================================================
python -m backend.app
pause
