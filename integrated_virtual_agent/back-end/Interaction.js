const express = require("express");
const path = require("path");
// Using native fetch (available in Node.js 18+)
// No need to import node-fetch

require("dotenv").config({ path: path.resolve(__dirname, "../.env") }); // Adjust path to root
const fs = require("fs");
const { spawn } = require("child_process");
const ffmpegStatic = require("ffmpeg-static"); // Path to the static binary

// Startup check for FFmpeg
try {
    console.log(`[Startup Debug] Checking FFmpeg at: ${ffmpegStatic}`);
    if (fs.existsSync(ffmpegStatic)) {
        console.log(`[Startup Debug] FFmpeg binary exists.`);
        try {
            fs.chmodSync(ffmpegStatic, 0o755);
            console.log(`[Startup Debug] Set +x permission on FFmpeg.`);
        } catch (e) {
            console.error(`[Startup Debug] Failed to chmod FFmpeg: ${e.message}`);
        }

        // Try running version check
        const versionProcess = spawn(ffmpegStatic, ['-version']);
        versionProcess.stdout.on('data', (d) => console.log(`[Startup Debug] FFmpeg Version: ${d.toString().split('\n')[0]}`));
        versionProcess.stderr.on('data', (d) => console.log(`[Startup Debug] FFmpeg stderr: ${d.toString()}`));
        versionProcess.on('close', (c) => console.log(`[Startup Debug] FFmpeg version check exited with ${c}`));
    } else {
        console.error(`[Startup Debug] ❌ FFmpeg binary NOT found!`);
    }
} catch (e) {
    console.error(`[Startup Debug] Error validating FFmpeg: ${e.message}`);
}

// If you want to use OpenAI for audio generation only
const OpenAI = require("openai");
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const router = express.Router();
router.use(express.static(path.join(__dirname, "public")));
const jsonDir = path.resolve(__dirname, "./json");
const { v4: uuidv4 } = require("uuid");

// URL of your Python AI Negotiator API
let apiBase = "http://localhost:5000";
let apiUrl = "http://localhost:5000/negotiate";

if (process.env.AI_NEGOTIATOR_API_URL) {
    apiUrl = process.env.AI_NEGOTIATOR_API_URL;
    apiBase = apiUrl.replace("/negotiate", "");
} else if (process.env.AI_NEGOTIATOR_HOST) {
    const host = process.env.AI_NEGOTIATOR_HOST;
    console.log(`[Interaction.js] Detected AI_NEGOTIATOR_HOST: ${host}`);

    // Check if it's a public Render URL (contains dot and is not a versioned internal name)
    // or if it starts with http/https
    if (host.startsWith("http")) {
        apiBase = host;
    } else if (host.includes(".") && !host.includes(":")) {
        // Likely a public domain like app.onrender.com
        apiBase = `https://${host}`;
    } else {
        // Internal service name or host:port
        if (host.includes(":")) {
            apiBase = `http://${host}`;
        } else {
            // Fallback to internal port 10000
            apiBase = `http://${host}:10000`;
        }
    }
    apiUrl = `${apiBase}/negotiate`;
    console.log(`[Interaction.js] Constructed API URL: ${apiUrl}`);
}

const AI_NEGOTIATOR_API_BASE = apiBase;
const AI_NEGOTIATOR_API_URL = apiUrl;
const AI_NEGOTIATOR_HANDSHAKE_URL = `${AI_NEGOTIATOR_API_BASE}/handshake`;
const AI_NEGOTIATOR_HEALTH_URL = `${AI_NEGOTIATOR_API_BASE}/health`;

// Connection status tracking
let backendConnectionStatus = {
    connected: false,
    lastCheck: null,
    lastError: null,
    consecutiveFailures: 0
};

// Function to check backend connectivity with handshake
async function checkBackendConnection() {
    const timestamp = new Date().toISOString();
    console.log(`[${timestamp}] Checking backend connection to ${AI_NEGOTIATOR_API_BASE}...`);

    try {
        // First try health check with timeout
        const healthController = new AbortController();
        const healthTimeout = setTimeout(() => {
            healthController.abort();
        }, 5000);

        let healthResponse;
        try {
            healthResponse = await fetch(AI_NEGOTIATOR_HEALTH_URL, {
                method: "GET",
                headers: { "Content-Type": "application/json" },
                signal: healthController.signal
            });
            clearTimeout(healthTimeout);
        } catch (fetchError) {
            clearTimeout(healthTimeout);
            console.error(`[${timestamp}] Health check FAILED for ${AI_NEGOTIATOR_HEALTH_URL}`);
            console.error(`Error details:`, fetchError);
            if (fetchError.cause) console.error(`Cause:`, fetchError.cause);

            if (fetchError.name === 'AbortError' || fetchError.message?.includes('aborted')) {
                throw new Error(`Health check timeout after 5 seconds`);
            }
            // Re-throw connection errors
            if (fetchError.code === 'ECONNREFUSED' || fetchError.code === 'ECONNRESET') {
                throw new Error(`Cannot connect to backend at ${AI_NEGOTIATOR_API_BASE}: ${fetchError.message}`);
            }
            throw fetchError;
        }

        // Check if we got a valid response
        if (!healthResponse) {
            throw new Error(`Health check returned no response`);
        }

        if (!healthResponse.ok) {
            let errorText = '';
            try {
                errorText = await healthResponse.text();
            } catch (e) {
                errorText = `Could not read error response: ${e.message}`;
            }
            throw new Error(`Health check failed with status ${healthResponse.status}: ${errorText}`);
        }

        const healthData = await healthResponse.json();
        console.log(`[${timestamp}] Health check successful:`, healthData);

        // Then try handshake with timeout
        const handshakeController = new AbortController();
        const handshakeTimeout = setTimeout(() => {
            handshakeController.abort();
        }, 5000);

        let handshakeResponse;
        try {
            handshakeResponse = await fetch(AI_NEGOTIATOR_HANDSHAKE_URL, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    message: "Connection test from Node.js backend",
                    sessionId: "connection-test",
                    timestamp: timestamp
                }),
                signal: handshakeController.signal
            });
            clearTimeout(handshakeTimeout);
        } catch (fetchError) {
            clearTimeout(handshakeTimeout);
            if (fetchError.name === 'AbortError' || fetchError.message?.includes('aborted')) {
                throw new Error(`Handshake timeout after 5 seconds`);
            }
            // Re-throw connection errors
            if (fetchError.code === 'ECONNREFUSED' || fetchError.code === 'ECONNRESET') {
                throw new Error(`Cannot connect to backend at ${AI_NEGOTIATOR_API_BASE}: ${fetchError.message}`);
            }
            throw fetchError;
        }

        // Check if we got a valid response
        if (!handshakeResponse) {
            throw new Error(`Handshake returned no response`);
        }

        if (!handshakeResponse.ok) {
            let errorText = '';
            try {
                errorText = await handshakeResponse.text();
            } catch (e) {
                errorText = `Could not read error response: ${e.message}`;
            }
            throw new Error(`Handshake failed with status ${handshakeResponse.status}: ${errorText}`);
        }

        const handshakeData = await handshakeResponse.json();
        console.log(`[${timestamp}] Handshake successful:`, handshakeData);

        backendConnectionStatus = {
            connected: true,
            lastCheck: timestamp,
            lastError: null,
            consecutiveFailures: 0
        };

        return { success: true, health: healthData, handshake: handshakeData };

    } catch (error) {
        backendConnectionStatus.consecutiveFailures++;
        backendConnectionStatus.lastError = error.message;
        backendConnectionStatus.lastCheck = timestamp;
        backendConnectionStatus.connected = false;

        console.error(`[${timestamp}] Backend connection check FAILED:`, {
            error: error.message,
            code: error.code,
            type: error.type,
            name: error.name,
            consecutiveFailures: backendConnectionStatus.consecutiveFailures,
            url: AI_NEGOTIATOR_API_BASE,
            healthUrl: AI_NEGOTIATOR_HEALTH_URL,
            handshakeUrl: AI_NEGOTIATOR_HANDSHAKE_URL
        });

        return { success: false, error: error.message };
    }
}

// Perform initial connection check on module load
checkBackendConnection().then(result => {
    if (result.success) {
        console.log("✓ Backend connection verified on startup");
    } else {
        console.error("✗ Backend connection failed on startup - API calls may fail");
        console.error("  Make sure the Flask API is running on port 5000");
        console.error(`  Expected URL: ${AI_NEGOTIATOR_API_BASE}`);
    }
});

// Periodic connection check (every 30 seconds)
setInterval(() => {
    checkBackendConnection();
}, 30000);

// The main function to handle user input
router.post("/:nodeId", async (req, res, next) => {
    const requestTimestamp = new Date().toISOString();
    console.log("=".repeat(80));
    console.log(`[STEP 4: NODE.JS] Request received at ${requestTimestamp}`);
    console.log("=".repeat(80));

    const nodeId = parseInt(req.params.nodeId);
    const additionalData = req.body || {};
    const userMessage = additionalData.userInput; // The user\'s message to send to the AI
    const sessionId = req.session?.id || "default-session"; // Use express-session\'s session ID or fallback
    const generationId = additionalData.generationId || null; // Track generational dialogue to abort old streams

    console.log(`[STEP 4: NODE.JS] Request details:`, {
        nodeId: nodeId,
        userMessage: userMessage,
        userMessageLength: userMessage?.length || 0,
        sessionId: sessionId,
        generationId: generationId,
        body: req.body,
        headers: req.headers
    });

    if (!userMessage) {
        console.error("=".repeat(80));
        console.error(`[STEP 4: NODE.JS] ❌ ERROR: No user input provided!`);
        console.error("=".repeat(80));
        return res.status(400).json({ error: "No user input provided" });
    }

    // Log connection status before making request
    console.log(`[STEP 4: NODE.JS] Backend connection status:`, {
        connected: backendConnectionStatus.connected,
        lastCheck: backendConnectionStatus.lastCheck,
        consecutiveFailures: backendConnectionStatus.consecutiveFailures,
        lastError: backendConnectionStatus.lastError
    });

    // Warn if backend appears disconnected
    if (!backendConnectionStatus.connected && backendConnectionStatus.consecutiveFailures > 0) {
        console.warn(`[${requestTimestamp}] WARNING: Backend connection status is DOWN. Attempting request anyway...`);
        console.warn(`[${requestTimestamp}] Last error: ${backendConnectionStatus.lastError}`);
    }

    try {
        // Call your Python AI Negotiator API with timeout
        console.log(`[STEP 5: NODE.JS] Preparing to call Flask API...`);
        console.log(`[STEP 5: NODE.JS] Flask URL: ${AI_NEGOTIATOR_API_URL}`);
        console.log(`[STEP 5: NODE.JS] Request payload:`, {
            userInput: userMessage,
            sessionId: sessionId
        });

        const requestController = new AbortController();
        let isTimeout = false;
        const requestTimeout = setTimeout(() => {
            isTimeout = true;
            console.log(`[STEP 5: NODE.JS] ⏱️ Request timeout reached after 30s!`);
            requestController.abort();
        }, 30000); // 30 second timeout

        // Listen for client aborts (e.g. barge-in)
        req.on('close', () => {
            if (req.socket && req.socket.destroyed) {
                console.log(`[STEP 5: NODE.JS] 🛑 Client closed TCP socket. Aborting Flask fetch for generation: ${generationId}`);
                requestController.abort();
            }
        });

        let aiResponse;
        try {
            console.log(`[STEP 5: NODE.JS] Sending request to Flask...`);
            aiResponse = await fetch(AI_NEGOTIATOR_API_URL, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    userInput: userMessage,
                    sessionId: sessionId
                }),
                signal: requestController.signal
            });
            clearTimeout(requestTimeout);
            console.log(`[STEP 5: NODE.JS] ✓ Response received from Flask!`);
            console.log(`[STEP 5: NODE.JS] Response status: ${aiResponse.status} ${aiResponse.statusText}`);
            console.log(`[STEP 5: NODE.JS] Response ok: ${aiResponse.ok}`);
        } catch (fetchError) {
            clearTimeout(requestTimeout);
            console.error("=".repeat(80));
            console.error(`[STEP 5: NODE.JS] ❌ EXCEPTION: Error calling Flask API!`);
            console.error(`[STEP 5: NODE.JS] Error name: ${fetchError.name}`);
            console.error(`[STEP 5: NODE.JS] Error message: ${fetchError.message}`);
            console.error(`[STEP 5: NODE.JS] Error stack:`, fetchError.stack);
            console.error("=".repeat(80));
            if (fetchError.name === 'AbortError') {
                if (isTimeout) {
                    throw new Error(`Request to AI Negotiator API timed out after 30 seconds`);
                } else {
                    throw new Error(`Request to AI Negotiator API aborted by client`);
                }
            }
            throw fetchError;
        }

        if (!aiResponse.ok) {
            const errorText = await aiResponse.text();
            console.error("=".repeat(80));
            console.error(`[STEP 5: NODE.JS] ❌ ERROR: Flask returned error status!`);
            console.error(`[STEP 5: NODE.JS] Status: ${aiResponse.status} ${aiResponse.statusText}`);
            console.error(`[STEP 5: NODE.JS] Error text:`, errorText);
            console.error("=".repeat(80));
            return res.status(aiResponse.status).json({ error: `AI Negotiator API error: ${errorText}` });
        }

        // Update connection status on success
        if (!backendConnectionStatus.connected) {
            backendConnectionStatus.connected = true;
            backendConnectionStatus.consecutiveFailures = 0;
            backendConnectionStatus.lastError = null;
            console.log(`[STEP 5: NODE.JS] ✓ Backend connection restored!`);
        }

        console.log(`[STEP 5: NODE.JS] Parsing Flask response JSON...`);
        const aiData = await aiResponse.json();
        console.log(`[STEP 5: NODE.JS] ✓ JSON parsed successfully`);
        console.log(`[STEP 5: NODE.JS] Response data keys:`, Object.keys(aiData));
        console.log(`[STEP 5: NODE.JS] Reply length: ${aiData.reply?.length || 0}`);

        const dialogue = aiData.reply; // This is the text from your AI agent

        if (!dialogue) {
            console.warn("=".repeat(80));
            console.warn(`[STEP 5: NODE.JS] ⚠️ WARNING: Flask returned empty reply!`);
            console.warn("=".repeat(80));
            return res.status(200).json({ dialogue: "I\'m sorry, I don\'t have a response right now.", audio: null });
        }

        console.log(`[STEP 5: NODE.JS] ✓ Got dialogue from Flask: ${dialogue.substring(0, 100)}...`);

        console.log(`[STEP 6: NODE.JS] Splitting dialogue into sentences...`);
        const sentences = splitTextIntoSentences(dialogue);
        console.log(`[STEP 6: NODE.JS] Split into ${sentences.length} sentences`);

        console.log(`[STEP 6: NODE.JS] Setting response headers...`);
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        console.log(`[STEP 6: NODE.JS] ✓ Headers set`);

        // Process first sentence immediately
        console.log(`[STEP 6: NODE.JS] Processing first sentence...`);
        const firstSentence = sentences[0];
        console.log(`[STEP 6: NODE.JS] First sentence: ${firstSentence.substring(0, 50)}...`);

        const firstChunk = await processSentence(firstSentence, {
            nodeId: nodeId,
            dialogue: dialogue,
            wholeDialogue: dialogue,
            input: { nextNode: nodeId + 1 }, // Adjust nextNode logic as needed for AI-driven flow
            options: [], // AI agent will determine options or just free text input
            generationId: generationId
        }, true);

        console.log(`[STEP 6: NODE.JS] ✓ First chunk processed, writing to response...`);
        console.log(`[STEP 6: NODE.JS] First chunk type: ${firstChunk.type}`);
        res.write(JSON.stringify(firstChunk) + "\n");
        console.log(`[STEP 6: NODE.JS] ✓ First chunk written`);

        // Process remaining sentences concurrently
        console.log(`[STEP 6: NODE.JS] Processing ${sentences.length - 1} remaining sentences...`);
        const remainingChunksPromises = sentences.slice(1).map((sentence, index) => {
            console.log(`[STEP 6: NODE.JS] Processing sentence ${index + 2}/${sentences.length}...`);
            return processSentence(sentence, {
                nodeId: nodeId,
                dialogue: dialogue,
                wholeDialogue: dialogue,
                input: { nextNode: nodeId + 1 },
                options: [],
                generationId: generationId
            }, false);
        });

        try {
            console.log(`[STEP 6: NODE.JS] Waiting for all chunks to process...`);
            const remainingChunks = await Promise.all(remainingChunksPromises);
            console.log(`[STEP 6: NODE.JS] ✓ All ${remainingChunks.length} chunks processed`);

            console.log(`[STEP 6: NODE.JS] Writing remaining chunks to response...`);
            remainingChunks.forEach((chunk, index) => {
                console.log(`[STEP 6: NODE.JS] Writing chunk ${index + 1}/${remainingChunks.length}...`);
                res.write(JSON.stringify(chunk) + "\n");
            });
            console.log(`[STEP 6: NODE.JS] ✓ All chunks written`);

            const responseData = {
                nodeId: nodeId,
                dialogue: dialogue,
                audio: null,
                input: { nextNode: nodeId + 1 }, // Or determine dynamically from AI response
                options: [], // Or determine dynamically from AI response
                type: "END CHUNK",
                wholeDialogue: dialogue,
                generationId: generationId
            };

            console.log(`[STEP 6: NODE.JS] Writing final END CHUNK...`);
            console.log(`[STEP 6: NODE.JS] Final response data:`, responseData);
            res.write(JSON.stringify(responseData) + "\n");
            console.log(`[STEP 6: NODE.JS] Ending response stream...`);
            res.end();
            console.log("=".repeat(80));
            console.log(`[STEP 6: NODE.JS] ✓ Response sent successfully!`);
            console.log("=".repeat(80));

        } catch (err) {
            console.error("=".repeat(80));
            console.error(`[STEP 6: NODE.JS] ❌ ERROR processing remaining chunks!`);
            console.error(`[STEP 6: NODE.JS] Error:`, err);
            console.error("=".repeat(80));
            res.status(500).end();
        }

    } catch (err) {
        const errorTimestamp = new Date().toISOString();
        console.error(`[${errorTimestamp}] Error during AI Negotiator API call or processing:`, {
            error: err.message,
            type: err.type,
            code: err.code,
            errno: err.errno,
            stack: err.stack,
            url: AI_NEGOTIATOR_API_URL,
            sessionId: sessionId,
            nodeId: nodeId
        });

        // Update connection status on error
        backendConnectionStatus.connected = false;
        backendConnectionStatus.consecutiveFailures++;
        backendConnectionStatus.lastError = err.message;
        backendConnectionStatus.lastCheck = errorTimestamp;

        // Provide more detailed error message
        let errorMessage = "Failed to get response from AI Negotiator";
        if (err.code === "ECONNREFUSED" || err.code === "ECONNRESET") {
            errorMessage = `Backend connection failed. Is the Flask API running on port 5000? Error: ${err.message}`;
            console.error(`[${errorTimestamp}] Connection error detected. Check if Flask server is running.`);
        } else if (err.type === "system" && err.errno === "ECONNRESET") {
            errorMessage = `Connection was reset by the backend server. The server may have crashed or closed the connection.`;
            console.error(`[${errorTimestamp}] Connection reset - backend may have crashed`);
        }

        return res.status(500).json({
            error: errorMessage,
            details: {
                code: err.code,
                type: err.type,
                message: err.message,
                backendUrl: AI_NEGOTIATOR_API_BASE,
                connectionStatus: backendConnectionStatus
            }
        });
    }
});

// Helper function to process and send response
async function processAndSendResponse(res, nodeId, dialogue, nextNode, options) {
    try {
        res.setHeader("Content-Type", "application/json; charset=utf-8");

        // Generate audio for the dialogue
        const sentences = splitTextIntoSentences(dialogue);

        // Process first sentence immediately
        const firstSentence = sentences[0];
        const firstChunk = await processSentence(firstSentence, {
            nodeId: nodeId,
            dialogue: dialogue,
            wholeDialogue: dialogue,
            input: { nextNode: nextNode },
            options: options
        }, true);

        res.write(JSON.stringify(firstChunk) + "\n");

        // Process remaining sentences concurrently
        const remainingChunksPromises = sentences.slice(1).map((sentence, index) =>
            processSentence(sentence, {
                nodeId: nodeId,
                dialogue: dialogue,
                wholeDialogue: dialogue,
                input: { nextNode: nextNode },
                options: options
            }, false)
        );

        try {
            const remainingChunks = await Promise.all(remainingChunksPromises);

            // Stream remaining chunks as they finish
            remainingChunks.forEach(chunk => {
                res.write(JSON.stringify(chunk) + "\n");
            });

            // Send the final response data
            const responseData = {
                nodeId: nodeId,
                dialogue: dialogue,
                audio: null,
                input: { nextNode: nextNode },
                options: options,
                type: "END CHUNK",
                wholeDialogue: dialogue
            };

            console.log("Sending final response:", responseData);
            res.write(JSON.stringify(responseData) + "\n");
            res.end();

        } catch (err) {
            console.error("Error processing remaining chunks:", err);
            res.status(500).end();
        }
    } catch (err) {
        console.error("Error in processAndSendResponse:", err);
        res.status(500).json({ error: "Failed to process response" });
    }
}

// Helper function to process a single sentence
async function processSentence(sentence, nodeData, isFirstChunk) {
    const chunkType = isFirstChunk ? "NEW AUDIO" : "CHUNK";
    const createdFiles = [];
    const tempDir = "./audio"; // Directory for temporary files
    const gender = "female";

    let sentenceAudio = null;
    let audioError = null;
    try {
        // Ensure /tmp directory exists
        if (!fs.existsSync(tempDir)) {
            fs.mkdirSync(tempDir, { recursive: true });
            console.log(`Created directory: ${tempDir}`);
        }

        // URGENT FIX: Use ffmpeg-static to get the correct binary path and spawn directly
        // fluent-ffmpeg often fails on Render due to missing ffprobe
        const ffmpegStatic = require('ffmpeg-static');
        const { spawn } = require('child_process');

        console.log(`[Audio Debug] OpenAI Key present: ${process.env.OPENAI_API_KEY.substring(0, 5)}...`);
        console.log(`[Audio Debug] FFmpeg static path: ${ffmpegStatic}`);

        // Ensure the binary is executable (Render sometimes mounts node_modules as read-only or no-exec)
        try {
            if (fs.existsSync(ffmpegStatic)) {
                fs.chmodSync(ffmpegStatic, 0o755);
                console.log("[Audio Debug] Set +x permission on ffmpeg binary");
            }
        } catch (e) {
            console.error("[Audio Debug] Failed to chmod ffmpeg binary (might be read-only fs):", e.message);
        }

        const voice = gender === "male" ? "echo" : "shimmer";

        // Generate audio
        const mp3 = await openai.audio.speech.create({
            model: "tts-1",
            voice: voice,
            input: sentence,
            response_format: "wav",
        });

        const buffer = Buffer.from(await mp3.arrayBuffer());
        const uniqueFilename = `speech_${uuidv4()}.wav`;
        const speechFile = path.resolve(tempDir, uniqueFilename);
        await fs.promises.writeFile(speechFile, buffer);
        console.log(`[Audio Debug] Wrote ${buffer.length} bytes to ${speechFile}`);
        createdFiles.push(speechFile);

        // Speed up audio using direct spawn
        const spedUpFilename = `spedup_${uniqueFilename}`;
        const spedUpFilePath = path.resolve(tempDir, spedUpFilename);

        console.log(`[Audio Debug] Spawning ffmpeg: ${ffmpegStatic} -hide_banner -loglevel error -i ${speechFile} -filter:a atempo=1.1 ${spedUpFilePath}`);

        await new Promise((resolve, reject) => {
            const ffmpegProcess = spawn(ffmpegStatic, [
                '-hide_banner',
                '-loglevel', 'error',
                '-i', speechFile,
                '-filter:a', 'atempo=1.1',
                '-y', // Overwrite output files
                spedUpFilePath
            ]);

            let stderrCheck = '';

            ffmpegProcess.stdout.on('data', (data) => {
                console.log(`[FFmpeg stdout]: ${data}`);
            });

            ffmpegProcess.stderr.on('data', (data) => {
                // FFmpeg writes progress/stats to stderr
                const dataStr = data.toString();
                stderrCheck += dataStr;
            });

            ffmpegProcess.on('close', (code) => {
                if (code === 0) {
                    console.log(`[Audio Debug] FFmpeg process finished successfully.`);
                    resolve();
                } else {
                    console.error(`[Audio Debug] FFmpeg process exited with code ${code}`);
                    console.error(`[Audio Debug] FULL FFmpeg stderr output:\n${stderrCheck}`);
                    reject(new Error(`ffmpeg exited with code ${code}. Stderr: ${stderrCheck}`));
                }
            });

            ffmpegProcess.on('error', (err) => {
                console.error(`[Audio Debug] Failed to start ffmpeg process:`, err);
                reject(err);
            });
        });
        createdFiles.push(spedUpFilePath);

        // Convert to Base64
        const spedUpBuffer = await fs.promises.readFile(spedUpFilePath);
        const audioBase64 = spedUpBuffer.toString("base64");

        // Transcription
        const transcriptionResponse = await openai.audio.transcriptions.create({
            file: fs.createReadStream(spedUpFilePath),
            model: "whisper-1",
            response_format: "verbose_json",
            timestamp_granularities: ["word", "segment"],
        });

        sentenceAudio = transcriptionResponse?.words
            ? {
                audioBase64,
                words: transcriptionResponse.words.map(x => x.word),
                wtimes: transcriptionResponse.words.map(x => 1000 * x.start - 150),
                wdurations: transcriptionResponse.words.map(x => 1000 * (x.end - x.start)),
            }
            : { audioBase64 };
    } catch (error) {
        console.error("Error processing sentence:", error);
        audioError = error;
    } finally {
        // Cleanup: Delete all created audio files
        for (const filePath of createdFiles) {
            try {
                await fs.promises.unlink(filePath);
                // console.log(`Deleted file: ${filePath}`);
            } catch (cleanupError) {
                console.error(`Failed to delete file: ${filePath}`, cleanupError);
            }
        }
    }

    // Always return text so the UI can render even if audio fails
    return {
        nodeId: nodeData.nodeId,
        dialogue: sentence,
        audio: sentenceAudio,
        input: nodeData.input || null,
        options: nodeData.options || [],
        type: chunkType,
        wholeDialogue: nodeData.wholeDialogue,
        generationId: nodeData.generationId,
        error: audioError ? `Audio generation failed: ${audioError.message || audioError}` : null
    };
}

function splitTextIntoSentences(text) {
    // Modern approach using Intl.Segmenter
    if (typeof Intl !== "undefined" && Intl.Segmenter) {
        const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
        return Array.from(segmenter.segment(text), segment => segment.segment);
    }

    // Fallback for environments without Intl.Segmenter
    return text.match(/[^.!?]+[.!?]+/g) || [text];
}

// Route to check backend connection status (for debugging)
router.get("/backend-status", async (req, res) => {
    const status = {
        ...backendConnectionStatus,
        apiBase: AI_NEGOTIATOR_API_BASE,
        apiUrl: AI_NEGOTIATOR_API_URL,
        healthUrl: AI_NEGOTIATOR_HEALTH_URL,
        handshakeUrl: AI_NEGOTIATOR_HANDSHAKE_URL
    };

    // Perform a fresh check if requested
    if (req.query.check === "true") {
        const result = await checkBackendConnection();
        status.lastCheckResult = result;
    }

    res.json(status);
});

// Route to manually trigger a connection check
router.post("/backend-check", async (req, res) => {
    const result = await checkBackendConnection();
    res.json({
        message: result.success ? "Connection check successful" : "Connection check failed",
        result: result,
        status: backendConnectionStatus
    });
});

module.exports = router;



