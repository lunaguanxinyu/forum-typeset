@echo off
cd /d "%~dp0"

where python >nul 2>nul
if not errorlevel 1 goto :run_python
where py >nul 2>nul
if not errorlevel 1 goto :run_py
goto :nopython

:run_python
python tools\floor_editor.py %*
if errorlevel 1 goto :fail
goto :eof

:run_py
py -3 tools\floor_editor.py %*
if errorlevel 1 goto :fail
goto :eof

:nopython
echo [ERROR] Python 3.8+ was not found in PATH.
echo Install Python from https://www.python.org/ and tick "Add python.exe to PATH".
echo Then run:  pip install -r requirements.txt
pause
goto :eof

:fail
echo [ERROR] Could not start the editor.
echo - If a Microsoft Store page opened: turn off the "python.exe" App Execution Alias
echo   in Settings ^> Apps ^> Advanced app settings ^> App execution aliases.
echo - Or install Python from https://www.python.org/ and tick "Add python.exe to PATH".
echo - Then run:  pip install -r requirements.txt
pause
