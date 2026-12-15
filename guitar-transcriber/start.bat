@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "TEMP=%CD%\.runtime"
set "TMP=%TEMP%"
set "TMPDIR=%TEMP%"
set "PIP_CACHE_DIR=%TEMP%\pip"
set "NUMBA_CACHE_DIR=%TEMP%\numba"
set "XDG_CACHE_HOME=%TEMP%\cache"
set "HF_HOME=%TEMP%\hf"
set "HF_HUB_OFFLINE=1"
set "HF_HUB_DISABLE_TELEMETRY=1"
set "MPLCONFIGDIR=%TEMP%\mpl"
set "PYTHONDONTWRITEBYTECODE=1"
set "PYTHONNOUSERSITE=1"
set "PYTHONUTF8=1"
set "OMP_NUM_THREADS=4"
set "OPENBLAS_NUM_THREADS=2"
if not exist "%TEMP%" mkdir "%TEMP%"

rem Prefer the existing local installation when its dependencies are complete.
set "PY=%CD%\venv\Scripts\python.exe"
if exist "%PY%" goto verify
if exist "D:\Pyth\python.exe" (
  "D:\Pyth\python.exe" -B -c "import fastapi,uvicorn,multipart,pretty_midi,imageio_ffmpeg,signal_analysis as s;assert s.pitch_model().is_file()" 2>nul
  if not errorlevel 1 set "PY=D:\Pyth\python.exe"
)
if exist "%PY%" goto verify
echo Preparing local Python environment...
python -m venv venv
if errorlevel 1 goto failed

:verify
"%PY%" -B -c "import fastapi,uvicorn,multipart,pretty_midi,imageio_ffmpeg,signal_analysis as s;assert s.pitch_model().is_file()" 2>nul
if not errorlevel 1 goto ready
if /i "%PY%"=="D:\Pyth\python.exe" goto failed
echo Installing local dependencies...
"%PY%" -m pip install --disable-pip-version-check -r requirements.txt
if errorlevel 1 goto failed
"%PY%" -m pip install --disable-pip-version-check --no-deps basic-pitch==0.4.0
if errorlevel 1 goto failed

:ready
if not exist ".models\UVR_MDXNET_Main.onnx" (
  echo Downloading optional vocal model to .models...
  "%PY%" -B fetch_model.py
  if errorlevel 1 echo Vocal model unavailable. Guitar transcription is still available.
)
echo Guitar transcription at http://localhost:8765
echo Open guitar.html and select Transcription. Press Ctrl+C to stop.
"%PY%" -B server.py
if errorlevel 1 goto failed
exit /b 0

:failed
echo Unable to start. Use Python 3.10 or newer and check the error above.
pause
exit /b 1
