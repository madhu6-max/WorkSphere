@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 24 LTS from https://nodejs.org/ first.& pause & exit /b 1)
set "FRONTEND_ENV=.env"
if not exist ".env" (
  if exist ".env.local" (
    set "FRONTEND_ENV=.env.local"
  ) else (
    copy ".env.example" ".env" >nul
    set "FRONTEND_ENV=.env"
  )
)
if not exist "backend\.env" copy "backend\.env.example" "backend\.env" >nul
findstr /r /c:"^VITE_SUPABASE_URL=https://" "%FRONTEND_ENV%" >nul || goto configure
findstr /r /c:"^VITE_SUPABASE_PUBLISHABLE_KEY=." "%FRONTEND_ENV%" >nul || goto configure
findstr /r /c:"^SUPABASE_URL=https://" "backend\.env" >nul || goto configure
findstr /r /c:"^SUPABASE_PUBLISHABLE_KEY=." "backend\.env" >nul || goto configure
echo Installing locked dependencies...
call npm ci || (pause & exit /b 1)
call npm --prefix backend ci || (pause & exit /b 1)
echo Starting WORKSPHERE frontend (http://localhost:5173) and backend (http://localhost:5000)...
call npm run dev
pause
exit /b 0
:configure
echo Fill the Supabase URL and publishable key in both env files (%FRONTEND_ENV% and backend\.env). Keep secret and Gemini keys only in backend\.env.
start "" notepad "%FRONTEND_ENV%"
start "" notepad "backend\.env"
echo After saving, run START_LOCAL.cmd again.
pause
exit /b 1
