@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

REM ============================================
REM HomeLearn 应用启动脚本
REM 功能：启动前先终止占用端口的旧进程，按需重启本地模型会话，再启动 Next.js 开发服务器
REM 用法：双击运行或在项目根目录执行 start-app.bat
REM ============================================

set "APP_PORT=10001"
REM 本地模型会话默认标签；实际以 .env 的 LOCAL_LLM_MODEL 为准
set "OLLAMA_RUN_MODEL=qwen2.5:7b"
REM 本地模型会话启动目录（用户指定，启动 ollama run 时的工作目录）
set "OLLAMA_RUN_DIR=E:\AI_Studio\LLM_Model"
REM 重启会话后等待多少秒再做启动确认
set "OLLAMA_START_WAIT_SEC=3"

echo ============================================
echo   HomeLearn 应用启动器
echo ============================================
echo.

REM ---------- 第一步：查找并终止占用端口的旧进程 ----------
echo [1/3] 正在检查端口 %APP_PORT% 的占用情况...

set "OLD_PID="
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":%APP_PORT%" ^| findstr "LISTENING"') do (
    set "OLD_PID=%%a"
)

if defined OLD_PID (
    echo       发现旧进程 PID=!OLD_PID!，正在终止...
    taskkill /F /PID !OLD_PID! >nul 2>&1
    if errorlevel 1 (
        echo       [警告] 终止 PID=!OLD_PID! 失败，可能需要管理员权限
    ) else (
        echo       旧进程已终止
    )
) else (
    echo       端口 %APP_PORT% 未被占用
)

REM ---------- 第二步：检查依赖、环境与本地模型 ----------
echo [2/3] 正在检查运行环境与本地模型...

if not exist "node_modules" (
    echo       未找到 node_modules，正在安装依赖...
    call npm install
    if errorlevel 1 (
        echo       [错误] 依赖安装失败，请先手动执行 npm install
        goto :fail
    )
)

if not exist ".env" if not exist ".env.local" (
    echo       [警告] 未找到 .env / .env.local，请从 .env.example 复制并配置
)

REM ---------- 本地模型预检查：先读 .env，再用 .env.local 覆盖同名键 ----------
set "LOCAL_LLM_ON="
set "LOCAL_LLM_MODEL_VALUE="
if exist ".env" call :read_llm_env ".env"
if exist ".env.local" call :read_llm_env ".env.local"
if defined LOCAL_LLM_ON set "LOCAL_LLM_ON=!LOCAL_LLM_ON:"=!"
if defined LOCAL_LLM_MODEL_VALUE set "LOCAL_LLM_MODEL_VALUE=!LOCAL_LLM_MODEL_VALUE:"=!"
if not defined LOCAL_LLM_MODEL_VALUE set "LOCAL_LLM_MODEL_VALUE=!OLLAMA_RUN_MODEL!"

if /I "!LOCAL_LLM_ON!"=="true" set "LOCAL_LLM_FLAG=1"
if /I "!LOCAL_LLM_ON!"=="1" set "LOCAL_LLM_FLAG=1"
if /I "!LOCAL_LLM_ON!"=="yes" set "LOCAL_LLM_FLAG=1"
if /I "!LOCAL_LLM_ON!"=="on" set "LOCAL_LLM_FLAG=1"

if defined LOCAL_LLM_FLAG (
    echo       本地模型已启用，正在检查 Ollama 服务...
    set "OLLAMA_LISTENING="
    for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":11434" ^| findstr "LISTENING"') do set "OLLAMA_LISTENING=1"
    if defined OLLAMA_LISTENING (
        echo       Ollama 服务已监听 11434 端口
        where ollama >nul 2>&1
        if errorlevel 1 (
            echo       [警告] 未找到 ollama 命令，无法核对模型标签；请确认 LOCAL_LLM_MODEL 已安装
        ) else if defined LOCAL_LLM_MODEL_VALUE (
            ollama list | findstr /I /C:"!LOCAL_LLM_MODEL_VALUE!" >nul
            if errorlevel 1 (
                echo       [警告] Ollama 未安装模型 !LOCAL_LLM_MODEL_VALUE!
                echo               可执行 ollama pull !LOCAL_LLM_MODEL_VALUE!，或把 .env 改为已安装标签
                echo               可先执行 ollama list 查看当前模型
            ) else (
                echo       本地模型已就绪：!LOCAL_LLM_MODEL_VALUE!
            )
        )
    ) else (
        echo       [警告] Ollama 服务未监听 11434 端口
        echo       本地模型调用会失败并自动回退云端；如需本地推理请按以下顺序启动：
        echo         1. ollama serve
        echo         2. cd /d !OLLAMA_RUN_DIR!
        echo         3. ollama run !LOCAL_LLM_MODEL_VALUE!
    )
) else (
    echo       本地模型未启用（LOCAL_LLM_ENABLED 非 true），跳过 Ollama 检查
)

if defined LOCAL_LLM_FLAG call :restart_ollama_run

REM ---------- 第三步：启动应用 ----------
echo [3/3] 正在启动应用...
echo.
echo       应用地址: http://localhost:%APP_PORT%
echo       按 Ctrl+C 停止应用
echo.

call npm run dev
set "DEV_EXIT=!ERRORLEVEL!"

echo.
if not "!DEV_EXIT!"=="0" (
    echo [错误] 应用启动失败，错误码 !DEV_EXIT!
    echo       请查看上方 npm run dev 输出；常见原因：端口占用、依赖缺失、.env 配置错误
    echo       本地模型不可用通常不会导致启动失败，网关会回退云端
    goto :fail
)

echo 应用已停止。
pause
exit /b 0

:fail
echo.
echo 启动失败。请检查后重试。
echo 若为本地模型问题：请确认 ollama serve 已启动，且 LOCAL_LLM_MODEL 与 ollama list 中的标签一致。
pause
exit /b 1

:restart_ollama_run
REM 仅停止命令行中含 run + 模型标签的 ollama 会话，不影响 ollama serve 常驻服务
if not exist "!OLLAMA_RUN_DIR!" (
    echo       [警告] 本地模型目录不存在，跳过会话重启：!OLLAMA_RUN_DIR!
    exit /b 0
)
echo       正在停止旧的 ollama run 会话：!LOCAL_LLM_MODEL_VALUE!
powershell -NoProfile -Command "$ErrorActionPreference='SilentlyContinue'; Get-CimInstance Win32_Process -Filter \"name='ollama.exe'\" | Where-Object { $_.CommandLine -like '*run*!LOCAL_LLM_MODEL_VALUE!*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
if errorlevel 1 (
    echo       [警告] 停止旧会话失败，请检查权限或手动关闭旧窗口
)
echo       正在指定目录重新启动本地模型会话...
echo       工作目录: !OLLAMA_RUN_DIR!
echo       启动命令: ollama run !LOCAL_LLM_MODEL_VALUE!
start "Ollama !LOCAL_LLM_MODEL_VALUE!" /D "!OLLAMA_RUN_DIR!" cmd /k "cd && ollama run !LOCAL_LLM_MODEL_VALUE!"

REM 等待后确认会话是否真的启动；未启动则在界面上给出手动启动命令
timeout /t !OLLAMA_START_WAIT_SEC! /nobreak >nul
set "OLLAMA_RUN_STARTED="
for /f "tokens=1" %%a in ('powershell -NoProfile -Command "$ErrorActionPreference=\"SilentlyContinue\"; Get-CimInstance Win32_Process | Where-Object { $_.Name -eq \"ollama.exe\" -and $_.CommandLine -like \"*run*!LOCAL_LLM_MODEL_VALUE!*\" } | Select-Object -First 1 -ExpandProperty ProcessId"') do set "OLLAMA_RUN_STARTED=%%a"
if defined OLLAMA_RUN_STARTED (
    echo       本地模型会话已启动，PID=!OLLAMA_RUN_STARTED!
) else (
    echo       [警告] 未检测到本地模型会话启动
    echo       请在新的命令行窗口手动执行以下命令：
    echo         cd /d !OLLAMA_RUN_DIR!
    echo         ollama run !LOCAL_LLM_MODEL_VALUE!
)
exit /b 0

:read_llm_env
REM 从指定 env 文件读取本地模型键；后调用的文件会覆盖先读取的值
for /f "usebackq eol=# tokens=1,* delims==" %%A in (%1) do (
    if /I "%%A"=="LOCAL_LLM_ENABLED" set "LOCAL_LLM_ON=%%B"
    if /I "%%A"=="LOCAL_LLM_MODEL" set "LOCAL_LLM_MODEL_VALUE=%%B"
)
exit /b 0
