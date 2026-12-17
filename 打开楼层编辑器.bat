@echo off
chcp 65001 >nul
cd /d "%~dp0"
python tools\floor_editor.py %*
if errorlevel 1 (
  echo.
  echo 启动失败：请先安装 Python 3.8+ 并运行 pip install -r requirements.txt
  pause
)
