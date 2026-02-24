AI Agent Deployment Guide & LLM Prompt
This guide outlines the "foolproof" method for deploying multi-service AI agents (Node.js + Python) to platforms like Render, specifically addressing common pitfalls like OS architecture mismatches (Mac vs. Linux) and binary dependencies (FFmpeg).

🚀 The "Foolproof" Strategy
1. Project Structure
Separate your services clearly. Don't mix backend and frontend dependencies.

config/
  render.yaml        # Infrastructure as Code (Blueprints)
src/
  backend/           # Python (Flask/FastAPI)
    requirements.txt # LINUX compatible versions only
  frontend/          # Node.js
    package.json     # scripts: "start", "build"
    interaction.js   # Audio/Logic
2. Dependency Management (Critical)
Python (
requirements.txt
)
NEVER use pip freeze > requirements.txt on a Mac/Windows machine if deploying to Linux. It includes OS-specific garbage (e.g., psycopg2-binary for Mac arm64).
DO manually list top-level libraries: flask, openai, langchain, gunicorn. Let the server resolve versions.
Node.js (
package.json
)
Engines: Explicitly set Node version to match your local dev environment or LTS.
json
"engines": { "node": ">=18.0.0" }
Binaries: If you use tools like ffmpeg, NEVER verify their existence with command -v ffmpeg or assume they are in the system PATH.
SOLUTION: Use ffmpeg-static and child_process.spawn.
javascript
const ffmpegPath = require('ffmpeg-static');
const { spawn } = require('child_process');
// usage: spawn(ffmpegPath, ['-i', ...])
3. The "Clean Build" Technique
Deployment platforms often cache node_modules. If you switch from Mac to Linux (or commit node_modules by mistake), the server tries to run Mac executables.

The Fix: Force a clean install in your build command.

Standard: npm install
Foolproof: rm -rf node_modules package-lock.json && npm install
4. Handling Audio/Binaries
Permissions: Binaries in node_modules might lose execution flags.
Code Fix:
javascript
if (fs.existsSync(ffmpegPath)) fs.chmodSync(ffmpegPath, 0o755);
Debugging: Always capture stderr when spawning processes. exit code 1 or 2 tells you nothing. stderr tells you "Permission denied" or "Syntax error".
🤖 Prompt for Future LLMs
Copy and paste this prompt when asking an AI to help you deploy a new agent. It forces them to avoid the mistakes we just fixed.

Context: I am deploying a multi-service AI agent (Python/Node.js) to Render/Vercel. My local machine is a Mac (ARM64), but the server is Linux (AMD64).

Instructions for Deployment:

Infrastructure: Create a 
render.yaml
 (Blueprint) that deploys both services from this repo.
Dependencies (Python): Review my 
requirements.txt
. Remove any local file paths, OS-specific wheels, or unnecessary packages. Keep it minimal (Flask, Gunicorn, OpenAI, etc.).
Dependencies (Node): Check 
package.json
. If I use ffmpeg, ensure I am using ffmpeg-static and NOT relying on system libraries.
Build Safety: In the build command, FORCE a clean install by using rm -rf node_modules && npm install to prevent architecture mismatches (Mac binaries running on Linux).
Code Safety: Check my code for hardcoded paths (e.g., /tmp). Use path.join(__dirname, ...) or relative paths.
Binaries: If using external binaries (like FFmpeg), inspect the code to ensure it sets chmod +x permissions before execution and captures stderr for debugging.
Goal: A single "Deploy to Render" click should work without me SSHing in to fix generic errors.

✅ Deployment Checklist
 Repo: .gitignore exists and excludes node_modules, venv, __pycache__, .env.
 Secrets: OPENAI_API_KEY is added to Render Environment Variables (not in code!).
 Config: render.yaml defines build/start commands for all services.
 Ports: Python backend binds to 0.0.0.0 (via Gunicorn), not localhost.